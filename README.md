# CredTrack - Multi-Business Credit and Financial Management App (COM640)

React Native (Expo, TypeScript) Android app with a Supabase (PostgreSQL) backend.
Manage supplier credit purchases, payments (automatic FIFO and manual allocation), customers and shareable PDF quotations for several businesses and users.

## 1. Backend setup (Supabase, free tier)
1. Create a project at https://supabase.com.
2. Dashboard > Authentication > Providers > Email: for demo/marking turn **Confirm email OFF** (otherwise users must click an email link before signing in).
3. Dashboard > SQL Editor > paste the whole of `supabase/schema.sql` > Run. (14 tables, 2 views, functions, RLS policies.)
   Then run `supabase/migrations/005_branding.sql` (business logo and quotation design) , `006_products.sql` (product catalog) , `007_invoices.sql` (customer invoices) , `008_invoice_payments.sql` (money received from customers) `009_inventory.sql` (stock, and Daraz / cash on delivery / paid-first orders) and `010_clear_data.sql` (clear data, owner only) `011_purchase_due_date.sql` (set a due date later) `012_barcodes_serials.sql` (barcodes, serial numbers and warranty) `013_returns_claims.sql` (customer returns and warranty claims) `014_partner_logos.sql` (partner brand logos on PDFs) `015_more_alerts.sql` (alerts for customer payments, claims, low stock and orders) and `016_fifo_costing.sql` (FIFO cost layers and gross profit) the same way.
4. Dashboard > Project Settings > API: copy the **Project URL** and the **anon public** key.
   Never use the `service_role` key in the app.

## 2. Run the app
```bash
npm install
cp .env.example .env        # then paste the URL and anon key
npx expo start              # press "a" with an Android emulator/phone connected, or scan the QR in Expo Go
```

## 3. Build the Android project / APK
The native Android Studio project is already generated in `android/` (`npx expo prebuild --platform android`).
- Android Studio: File > Open > select the `android` folder > Build > Build APK(s). Put the `.env` file in place first, because EXPO_PUBLIC_* values are compiled into the bundle.
- Or CLI: `cd android && ./gradlew assembleRelease` (APK in `android/app/build/outputs/apk/release/`).

## 3b. Web app for iPhone (PWA on Netlify)
`npm run build:web` creates the web app in `dist/`. Netlify reads `netlify.toml`, so no build settings are needed.
1. Push the project to GitHub, then in Netlify: Add new project > Import an existing project > pick the repository.
2. Before the first deploy add two environment variables, with the same values as `.env`: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Never add the `service_role` key.
3. In Supabase > Authentication > URL Configuration set **Site URL** to the Netlify address, so email links open the app.
4. On the iPhone open the address in Safari > Share > Add to Home Screen.

Differences on the web: no scheduled phone reminders, and an internet connection is always needed.

## 4. Tests
```bash
npm run typecheck    # TypeScript strict mode
npm test             # 30 unit tests: money and line rounding, product rows, FIFO allocation, quotation totals, dates
```
Database tests (RLS, roles, FIFO, reversal, quotations, products, 73 assertions): `supabase/tests/schema_tests.sql`. Load `schema.sql` and `migrations/006_products.sql` first.
They run against a plain PostgreSQL 16 using `supabase/tests/local_auth_stub.sql` to imitate Supabase `auth`. Not needed to run the app.

## 5. Project layout
```
app/            Expo Router screens (auth, tabs, suppliers, customers, purchases, payments, quotations, reports, team, settings)
src/lib/        money (integer-cents maths), allocation (FIFO), items, dates, pdf, notifications, supabase client
src/context/    AuthContext, BusinessContext (selected business + role)
src/components/ UI kit and items editor
supabase/       schema.sql (tables, views, RPCs, RLS), tests/
__tests__/      Jest unit tests
android/        Generated Android Studio project
```

## Design decisions
- All money is NUMERIC in PostgreSQL; the client computes previews in integer cents. Balances are views, never stored, so they cannot drift.
- Purchases, payments, allocations and quotations can only be written through SECURITY DEFINER functions that check role, business ownership and amounts. RLS lets members read only their own businesses.
- Quotations are independent records: they never touch supplier balances. A sent or accepted quotation can be copied into a customer invoice.
- Stock is never stored: the `product_stock` view adds purchases, subtracts invoices given to customers and online orders, and applies hand adjustments. Items match products by name.
- Customer invoices are separate from supplier invoices (purchases). Once given to the customer they cannot be edited or deleted. Payments (full or part) are kept as a history and can only be reversed; the paid amount is always recalculated from them.
