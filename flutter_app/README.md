# CredTrack Flutter Android Application

CredTrack is an Android-first Flutter application for managing supplier credit,
payments, products, inventory, customers, customer invoices, and basic reports.
It uses a separate Supabase project and does not connect to the original React
Native application's live database.

## Technology

- Flutter 3.29 / Dart 3.7
- `supabase_flutter`
- `flutter_riverpod`
- `go_router`
- `fl_chart`
- Material 3
- PostgreSQL + Supabase Auth/RLS

## Project layout

```text
lib/
  app.dart
  main.dart
  core/
  models/
  providers/
  router/
  services/
  features/
supabase/
  assignment_schema.sql
test/
```

The original React Native application remains unchanged in the parent project.

## Supabase setup

Run [supabase/assignment_schema.sql](supabase/assignment_schema.sql) once in the
**NEW assignment Supabase project's SQL Editor**.

Do not run this SQL against the original live database.

The SQL creates:

- Profiles and business membership
- Suppliers and products
- Purchases and purchase items
- Supplier payments and FIFO/manual allocations
- Customers
- Customer invoices and invoice payments
- Derived balance and stock views
- RLS policies
- Secure financial RPC functions

The app uses only the public URL and publishable key. Never place a
service-role or secret key in Flutter, Dart, Android resources, Git, or logs.

## Run

From `flutter_app`:

```powershell
flutter pub get
flutter run --dart-define=SUPABASE_URL=https://YOUR_NEW_PROJECT.supabase.co --dart-define=SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

The provided assignment project URL and publishable key are public client
credentials. They may be passed through `--dart-define`; the secret key must
never be used.

## Analyze and test

```powershell
flutter analyze
flutter test
```

The test suite currently covers money parsing and ISO-date formatting.

## Release APK

```powershell
flutter build apk --release --dart-define=SUPABASE_URL=https://YOUR_NEW_PROJECT.supabase.co --dart-define=SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

The APK is written to:

```text
build/app/outputs/flutter-apk/app-release.apk
```

## Manual verification still required

The SQL has been generated but cannot be claimed as configured until it is
executed in the new Supabase project. After executing it:

1. Create a test account.
2. Create a business.
3. Create a supplier and product.
4. Create a purchase.
5. Record an automatic FIFO payment.
6. Create a customer and invoice.
7. Record a customer payment.
8. Check supplier and customer balances.

## Assignment report

See [docs/COM640_CredTrack_Report.md](docs/COM640_CredTrack_Report.md).
