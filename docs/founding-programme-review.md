# Draft launch review — not approved for production
## Commercial decisions
- Five selected eligible UK travel professionals, £50 each, capped at £250. Manual voucher delivery after verified task completion; no requirement for positive feedback or affiliate enrolment.
- 20% of eligible net GBP subscription receipts (monthly or annual), excluding VAT, refunds and non-subscription revenue. 30-day hold, manual payout with reference. No commission at contract signature. No guaranteed income.
- First valid, verified introduction; no duplicate or self-referrals; existing opportunities excluded. Admin must verify supplier identity and eligibility. Confirm duration, cancellation, chargeback/recovery, payout minimum, tax, retention, and employer consent with owner before launch.
- Stripe: no existing Stripe checkout/webhook was found in this code or deployed Edge Functions. Use manual verified receipt ledger for now; do not issue or automate payouts. Future Stripe integration requires confirmed supplier-to-subscription mapping, signed invoice.paid webhook, currency/tax/discount reconciliation, invoice idempotency key, refund/dispute reconciliation, test-mode validation, and separately approved payout rail. No Stripe API keys needed for this draft.

## Privacy / operational approval
- Brand-led public copy, Vee explicitly an AI spokesperson. Do not include founder name, employer, personal contacts, or personal social links. Public Git history is separate from website anonymity: review visibility and commit metadata before promotion.
- Verified email for beta/referral applications, opt-in affiliate interest separate from feedback, no passenger data. Use explicit employer permission and affiliate disclosure. Admin-only programme and personal rows via RLS. Avoid collecting confidential supplier information. Review existing site privacy disclosures, data controller identity requirements and transfer/retention policies before launch. 
- Configure Supabase Auth redirect allowlist for staging /beta, /ref/*, /affiliate-hub. Verify actual email confirmation and sender branding. Public affiliate application form should get rate limiting/CAPTCHA before launch.
- No production database changes or actual emails, vouchers or payouts during review.

## Acceptance checklist (staging only)
1. Apply migration in a disposable/staging DB mirroring current schema (including 004/005 and deployed privilege guards). Check RLS and RPC permissions for anon, two ordinary verified users and admin.
2. Create six synthetic beta accounts; submit applications, approve five concurrently, confirm sixth rejected/waitlisted, submit feedback only as selected own user, mark completed then sent, verify £250 maximum and no unauthorised read/write.
3. Affiliate application -> admin approval -> email link login -> profile claim; verify 20%, correct URL, no direct claim by mismatched/ unverified email. Test independent affiliate and paused accounts.
4. Supplier referral link -> verified sign-in -> consent/enquiry; check attribution and duplicate/self rejection; admin reviews then marks signed; confirm zero commission until receipt recorded.
5. Enter £299 monthly and £3,588 annual eligible payment references; expected £59.80 and £717.60. Attempt duplicate receipt, zero/negative/future payment and unprivileged approval. Verify hold, payout reference, dispute handling, ledger balances and corrected aggregate totals.
6. Test unauthorised roles against all tables and RPCs; verify no access to other users' data. Review any remaining existing internal notes exposure.
7. Run pnpm build, lint, mobile route checks and auth flow in staging, including refresh/direct link. Review terms, transactional emails, voucher administration, and production deployment plan with owner.
