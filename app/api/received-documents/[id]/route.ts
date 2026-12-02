import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";

const editors = ["OWNER", "ADMIN", "ACCOUNTANT"];
const methods = ["BANK_TRANSFER", "CASH", "CARD", "OTHER"];

async function context() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const member = await prisma.companyMember.findFirst({ where: { userId: session.user.id } });
  return member ? { member, userId: session.user.id } : null;
}

async function parse(body: Record<string, unknown>, companyId: string) {
  const supplierName = typeof body.supplierName === "string" ? body.supplierName.trim() : "";
  const documentNumber = typeof body.documentNumber === "string" ? body.documentNumber.trim() : "";
  const amount = Number(body.amount);
  const issueDate = new Date(String(body.issueDate ?? ""));
  const dueDate = body.dueDate ? new Date(String(body.dueDate)) : null;
  const categoryId = typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null;
  if (!supplierName || !documentNumber || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(issueDate.getTime()) || (dueDate && Number.isNaN(dueDate.getTime()))) throw new Error("Dodavatel, číslo dokladu, datum a částka jsou povinné.");
  if (categoryId && !await prisma.category.findFirst({ where: { id: categoryId, companyId, isActive: true, type: { in: ["EXPENSE", "BOTH"] } } })) throw new Error("Vybraná kategorie výdaje není platná.");
  const paymentMethod = typeof body.paymentMethod === "string" && methods.includes(body.paymentMethod) ? body.paymentMethod : "BANK_TRANSFER";
  return { supplierName, documentNumber, amount, issueDate, dueDate, categoryId, paymentMethod: paymentMethod as "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER", supplierIco: typeof body.supplierIco === "string" ? body.supplierIco.trim() || null : null, supplierDic: typeof body.supplierDic === "string" ? body.supplierDic.trim() || null : null, currency: typeof body.currency === "string" && body.currency.trim() ? body.currency.trim().toUpperCase().slice(0, 3) : "CZK", note: typeof body.note === "string" ? body.note.trim() || null : null, attachmentUrl: typeof body.attachmentUrl === "string" ? body.attachmentUrl.trim() || null : null };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const value = await context();
  if (!value) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  const { id } = await params;
  const document = await prisma.receivedDocument.findFirst({ where: { id, companyId: value.member.companyId }, include: { category: true, payments: { orderBy: { paidAt: "desc" } } } });
  return document ? NextResponse.json({ document }) : NextResponse.json({ error: "Přijatý doklad nebyl nalezen." }, { status: 404 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const value = await context();
  if (!value) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  if (!editors.includes(value.member.role)) return NextResponse.json({ error: "Nemáte oprávnění měnit přijaté doklady." }, { status: 403 });
  try {
    const { id } = await params;
    const original = await prisma.receivedDocument.findFirst({ where: { id, companyId: value.member.companyId } });
    if (!original) throw new Error("Přijatý doklad nebyl nalezen.");
    const input = await parse(await request.json() as Record<string, unknown>, value.member.companyId);
    if (input.amount + 0.005 < Number(original.paidAmount)) throw new Error("Částka dokladu nesmí být nižší než již evidované úhrady.");
    const document = await prisma.$transaction(async tx => {
      const updated = await tx.receivedDocument.update({ where: { id }, data: input });
      await writeAudit(tx, { companyId: value.member.companyId, userId: value.userId, action: "UPDATE", entity: "RECEIVED_DOCUMENT", entityId: id, details: JSON.stringify({ before: { number: original.documentNumber, amount: String(original.amount) }, after: { number: input.documentNumber, amount: input.amount } }) });
      return updated;
    });
    return NextResponse.json({ document });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Doklad se nepodařilo upravit." }, { status: 400 }); }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const value = await context();
  if (!value) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  if (!editors.includes(value.member.role)) return NextResponse.json({ error: "Nemáte oprávnění mazat přijaté doklady." }, { status: 403 });
  try {
    const { id } = await params;
    const document = await prisma.receivedDocument.findFirst({ where: { id, companyId: value.member.companyId }, include: { payments: { select: { id: true } } } });
    if (!document) throw new Error("Přijatý doklad nebyl nalezen.");
    if (document.payments.length) throw new Error("Uhrazený nebo částečně uhrazený doklad nelze smazat. Nejprve zrušte jeho úhrady.");
    await prisma.$transaction(async tx => { await tx.receivedDocument.delete({ where: { id } }); await writeAudit(tx, { companyId: value.member.companyId, userId: value.userId, action: "DELETE", entity: "RECEIVED_DOCUMENT", entityId: id, details: document.documentNumber }); });
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Doklad se nepodařilo smazat." }, { status: 400 }); }
}

