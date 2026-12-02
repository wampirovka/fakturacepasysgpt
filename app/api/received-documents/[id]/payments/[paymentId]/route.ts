import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  const member = await prisma.companyMember.findFirst({ where: { userId: session.user.id } });
  if (!member) return NextResponse.json({ error: "Chybějící firma." }, { status: 401 });
  if (!['OWNER', 'ADMIN', 'ACCOUNTANT'].includes(member.role)) return NextResponse.json({ error: "Nemáte oprávnění rušit úhrady." }, { status: 403 });
  try {
    const { id, paymentId } = await params;
    await prisma.$transaction(async tx => {
      const payment = await tx.receivedDocumentPayment.findFirst({ where: { id: paymentId, receivedDocumentId: id, companyId: member.companyId } });
      if (!payment) throw new Error("Úhrada nebyla nalezena.");
      const document = await tx.receivedDocument.findFirst({ where: { id, companyId: member.companyId } });
      if (!document) throw new Error("Přijatý doklad nebyl nalezen.");
      await tx.financialMovement.deleteMany({ where: { receivedDocumentPaymentId: payment.id, companyId: member.companyId } });
      await tx.receivedDocumentPayment.delete({ where: { id: payment.id } });
      await tx.receivedDocument.update({ where: { id }, data: { paidAmount: Math.max(0, Number(document.paidAmount) - Number(payment.amount)) } });
      await writeAudit(tx, { companyId: member.companyId, userId: session.user.id, action: "DELETE", entity: "RECEIVED_DOCUMENT_PAYMENT", entityId: payment.id, details: String(payment.amount) });
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Úhradu se nepodařilo zrušit." }, { status: 400 }); }
}

