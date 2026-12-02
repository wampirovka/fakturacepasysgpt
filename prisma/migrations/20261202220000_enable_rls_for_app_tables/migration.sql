-- The application accesses PostgreSQL only through its server-side Prisma
-- connection. Do not expose accounting data through Supabase's Data API.
ALTER TABLE "public"."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Verification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Company" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CompanyMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."NumberingSeries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."InvoiceItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."InvoiceAdvanceApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CashDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."BankAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CashRegister" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ReceivedDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."FinancialMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Asset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ReceivedDocumentPayment" ENABLE ROW LEVEL SECURITY;

