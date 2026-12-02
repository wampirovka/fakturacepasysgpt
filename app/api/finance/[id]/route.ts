import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { FinancialMovementType } from "@/app/generated/prisma/client";

const editors = ["OWNER", "ADMIN", "ACCOUNTANT"];
const methods = ["BANK_TRANSFER", "CASH", "CARD", "OTHER"];

async function membership() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const member = await prisma.companyMember.findFirst({ where: { userId: session.user.id } });
  return member ? { member, userId: session.user.id } : null;
}

async function validateInput(body: Record<string, unknown>, companyId: string) {
  const type = body.type === "INCOME" || body.type === "EXPENSE" ? body.type : null;
  const amount = Number(body.amount);
  const date = new Date(String(body.date ?? ""));
  const method = typeof body.method === "string" && methods.includes(body.method) ? body.method : null;
  const categoryId = typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null;
  const bankAccountId = typeof body.bankAccountId === "string" && body.bankAccountId ? body.bankAccountId : null;
  const cashRegisterId = typeof body.cashRegisterId === "string" && body.cashRegisterId ? body.cashRegisterId : null;

  if (!type || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(date.getTime()) || !method) throw new Error("Neplatný finanční pohyb.");
  if (bankAccountId && cashRegisterId) throw new Error("Pohyb může být veden pouze na jednom účtu nebo v jedné pokladně.");
  if (method === "BANK_TRANSFER" && !bankAccountId) throw new Error("Pro bankovní pohyb vyberte bankovní účet.");
  if (method === "CASH" && !cashRegisterId) throw new Error("Pro hotovostní pohyb vyberte pokladnu.");

  if (categoryId) {
    const category = await prisma.category.findFirst({ where: { id: categoryId, companyId, isActive: true } });
    if (!category || (category.type !== "BOTH" && category.type !== type)) throw new Error("Vybraná kategorie není platná pro tento typ pohybu.");
  }
  if (bankAccountId && !await prisma.bankAccount.findFirst({ where: { id: bankAccountId, companyId, isActive: true } })) throw new Error("Bankovní účet nebyl nalezen.");
  if (cashRegisterId && !await prisma.cashRegister.findFirst({ where: { id: cashRegisterId, companyId, isActive: true } })) throw new Error("Pokladna nebyla nalezena.");

  return {
    type: type as FinancialMovementType, amount, date, method: method as "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER", categoryId, bankAccountId, cashRegisterId,
    description: typeof body.description === "string" ? body.description.trim() || null : null,
    note: typeof body.note === "string" ? body.note.trim() || null : null,
  };
}

async function findManual(id: string, companyId: string) {
  const movement = await prisma.financialMovement.findFirst({ where: { id, companyId } });
  if (!movement) throw new Error("Finanční pohyb nebyl nalezen.");
  if (movement.paymentId || movement.receivedDocumentPaymentId) {
    throw new Error("Pohyb vznikl automaticky z úhrady a nelze jej měnit ani smazat. Upravte nebo zrušte příslušnou úhradu.");
  }
  return movement;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await membership();
  if (!context) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  if (!editors.includes(context.member.role)) return NextResponse.json({ error: "Nemáte oprávnění měnit finance." }, { status: 403 });
  try {
    const { id } = await params;
    const body = await request.json() as Record<string, unknown>;
    const original = await findManual(id, context.member.companyId);
    const input = await validateInput(body, context.member.companyId);
    const movement = await prisma.$transaction(async tx => {
      const updated = await tx.financialMovement.update({ where: { id }, data: input });
      await writeAudit(tx, {
        companyId: context.member.companyId, userId: context.userId, action: "UPDATE", entity: "FINANCIAL_MOVEMENT", entityId: id,
        details: JSON.stringify({ before: { amount: String(original.amount), date: original.date, type: original.type }, after: { amount: input.amount, date: input.date, type: input.type } }),
      });
      return updated;
    });
    return NextResponse.json({ movement });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Pohyb se nepodařilo upravit." }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await membership();
  if (!context) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  if (!editors.includes(context.member.role)) return NextResponse.json({ error: "Nemáte oprávnění měnit finance." }, { status: 403 });
  try {
    const { id } = await params;
    const movement = await findManual(id, context.member.companyId);
    await prisma.$transaction(async tx => {
      await tx.financialMovement.delete({ where: { id } });
      await writeAudit(tx, { companyId: context.member.companyId, userId: context.userId, action: "DELETE", entity: "FINANCIAL_MOVEMENT", entityId: id, details: JSON.stringify({ amount: String(movement.amount), type: movement.type, date: movement.date }) });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Pohyb se nepodařilo smazat." }, { status: 400 });
  }
}

