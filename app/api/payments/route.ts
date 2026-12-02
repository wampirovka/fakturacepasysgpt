import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { reserveNumber } from "@/lib/numbering";

async function getMembership() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  return prisma.companyMember.findFirst({ where: { userId: session.user.id } });
}

export async function GET() {
  const membership = await getMembership();
  if (!membership) return NextResponse.json({ error: "Nepřihlášený uživatel nebo chybějící firma." }, { status: 401 });

  const payments = await prisma.payment.findMany({
    where: { companyId: membership.companyId },
    include: { invoice: { select: { id: true, number: true, type: true, customer: { select: { name: true } } } }, cashDocument: { select: { number: true } } },
    orderBy: { paidAt: "desc" },
  });
  return NextResponse.json({ payments });
}

export async function POST(request: Request) {
  const membership = await getMembership();
  if (!membership) return NextResponse.json({ error: "Nepřihlášený uživatel nebo chybějící firma." }, { status: 401 });
  if (!["OWNER", "ADMIN", "ACCOUNTANT"].includes(membership.role)) return NextResponse.json({ error: "Nemáte oprávnění zadávat úhrady." }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Neplatná data formuláře." }, { status: 400 }); }

  const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId : "";
  const amount = Number(body.amount ?? 0);
  const method = ["BANK_TRANSFER", "CASH", "CARD", "OTHER"].includes(String(body.method)) ? String(body.method) : "BANK_TRANSFER";
  const paidAt = body.paidAt ? new Date(String(body.paidAt)) : new Date();
  const note = typeof body.note === "string" ? body.note.trim() || null : null;
  const bankAccountId = typeof body.bankAccountId === "string" ? body.bankAccountId : null;
  const cashRegisterId = typeof body.cashRegisterId === "string" ? body.cashRegisterId : null;
  const categoryId = typeof body.categoryId === "string" ? body.categoryId : null;
  if (method === "BANK_TRANSFER" && !bankAccountId) return NextResponse.json({ error: "Pro bankovní úhradu vyberte bankovní účet." }, { status: 400 });
  if (method === "CASH" && !cashRegisterId) return NextResponse.json({ error: "Pro hotovostní úhradu vyberte pokladnu." }, { status: 400 });
  if (bankAccountId && cashRegisterId) return NextResponse.json({ error: "Úhrada může patřit pouze k jednomu účtu nebo jedné pokladně." }, { status: 400 });

  if (!invoiceId) return NextResponse.json({ error: "Faktura je povinná." }, { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "Částka úhrady musí být větší než 0." }, { status: 400 });
  if (Number.isNaN(paidAt.getTime())) return NextResponse.json({ error: "Neplatné datum úhrady." }, { status: 400 });

  try {
    const payment = await prisma.$transaction(async tx => {
      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, companyId: membership.companyId } });
      if (!invoice) throw new Error("Faktura nebyla nalezena.");
      if (["CANCELLED", "DRAFT"].includes(invoice.status)) throw new Error("Na tento doklad nelze zadat úhradu.");

      const [paymentAggregate, advanceAggregate] = await Promise.all([
        tx.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amount: true } }),
        tx.invoiceAdvanceApplication.aggregate({ where: { finalInvoiceId: invoice.id }, _sum: { amount: true } }),
      ]);
      const paidByPayments = Number(paymentAggregate._sum.amount ?? 0);
      const coveredByAdvances = Number(advanceAggregate._sum.amount ?? 0);
      const remaining = Number(invoice.total) - paidByPayments - coveredByAdvances;
      if (amount > Math.round((remaining + 0.000001) * 100) / 100) throw new Error(`Úhrada je vyšší než zbývající částka ${remaining.toFixed(2)} Kč.`);

      const newPaid = Math.round((paidByPayments + amount) * 100) / 100 + coveredByAdvances;
      const status = newPaid >= Number(invoice.total) ? "PAID" : "PARTIALLY_PAID";

      if (bankAccountId) {
        const account = await tx.bankAccount.findFirst({ where: { id: bankAccountId, companyId: membership.companyId, isActive: true } });
        if (!account) throw new Error("Bankovní účet nebyl nalezen.");
      }
      if (categoryId) {
        const category = await tx.category.findFirst({ where: { id: categoryId, companyId: membership.companyId, isActive: true } });
        if (!category || (category.type !== "BOTH" && category.type !== "INCOME")) throw new Error("Vybraná kategorie není platná pro příjem.");
      }

      if (cashRegisterId) {
        const register = await tx.cashRegister.findFirst({ where: { id: cashRegisterId, companyId: membership.companyId, isActive: true } });
        if (!register) throw new Error("Pokladna nebyla nalezena.");
      }

      const created = await tx.payment.create({
        data: { companyId: membership.companyId, invoiceId, amount, paidAt, method: method as any, note, bankAccountId, cashRegisterId },
      });

      await tx.invoice.update({ where: { id: invoice.id }, data: { paidAmount: newPaid, status } });

      await tx.financialMovement.create({
        data: {
          companyId: membership.companyId,
          type: "INCOME",
          amount,
          date: paidAt,
          method: method as any,
          description: `Úhrada faktury ${invoice.number ?? invoice.id}`,
          bankAccountId,
          cashRegisterId,
          invoiceId: invoice.id,
          paymentId: created.id,
          categoryId,
          note,
        },
      });

      if (method === "CASH") {
        const number = await reserveNumber(tx, membership.companyId, "CASH_DOCUMENT", paidAt.getFullYear());
        await tx.cashDocument.create({
          data: { companyId: membership.companyId, paymentId: created.id, number, date: paidAt, amount, method: "CASH", note },
        });
      }

      await writeAudit(tx, { companyId: membership.companyId, userId: membership.userId, action: "CREATE", entity: "PAYMENT", entityId: created.id, details: amount.toFixed(2) });

      return tx.payment.findUnique({
        where: { id: created.id },
        include: { invoice: { select: { id: true, number: true } }, cashDocument: true },
      });
    });

    return NextResponse.json({ payment }, { status: 201 });
  } catch (error) {
    console.error("POST /api/payments failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Nepodařilo se zadat úhradu." }, { status: 500 });
  }
}


