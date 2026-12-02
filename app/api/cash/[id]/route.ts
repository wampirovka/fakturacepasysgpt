import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Nepřihlášený uživatel." }, { status: 401 });
  const member = await prisma.companyMember.findFirst({ where: { userId: session.user.id } });
  if (!member) return NextResponse.json({ error: "Chybějící firma." }, { status: 401 });
  const { id } = await context.params;
  const document = await prisma.cashDocument.findFirst({
    where: { id, companyId: member.companyId },
    include: { company: true, payment: { include: { invoice: { select: { id: true, number: true, customer: { select: { name: true } } } } } } },
  });
  if (!document) return NextResponse.json({ error: "Pokladní doklad nebyl nalezen." }, { status: 404 });
  return NextResponse.json({ document });
}

