# COM640 CredTrack — Flutter Android Application

## Title page

**Project:** CredTrack  
**Module:** COM640 — Advanced Mobile Development  
**Platform:** Android  
**Technology:** Flutter, Dart, Supabase, PostgreSQL  
**Student name:** `[INSERT STUDENT NAME]`  
**Student ID:** `[INSERT STUDENT ID]`  
**Tutor:** `[INSERT TUTOR NAME]`  
**Submission date:** `[INSERT DATE]`

---

## 1. Introduction

CredTrack is a mobile business-management application for tracking supplier
credit, supplier payments, products, inventory, customers, sales invoices,
customer receipts, and basic financial reports.

The assignment implementation is a separate Flutter Android application.
The original React Native source remains unchanged and is used only as a
reference. The Flutter application uses a new Supabase project and does not
connect to the original live database.

## 2. Problem statement

Small businesses often track supplier credit, customer receivables, stock,
payments, and purchases in separate notebooks or spreadsheets. This causes
inconsistent balances and makes it difficult to identify what is owed to
suppliers or by customers.

CredTrack provides one mobile system with:

- Business-level data separation
- Authentication
- Supplier and customer records
- Purchase and invoice calculations
- Payment history
- FIFO and manual supplier-payment allocation
- Derived balances
- Basic reporting

## 3. Aim and objectives

### Aim

To develop a stable Flutter Android application for managing core business
financial records using Supabase.

### Objectives

- Authenticate users through Supabase Auth
- Create and select businesses
- Apply business-level row security
- Manage suppliers and products
- Create supplier purchases
- Record supplier payments
- Preserve FIFO/manual allocation rules
- Manage customers and customer invoices
- Record customer payments
- Display dashboard and report summaries
- Produce a release APK

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-01 | A user can register and sign in |
| FR-02 | A user can create a business |
| FR-03 | A user can select one of their businesses |
| FR-04 | A user can create/edit suppliers |
| FR-05 | A user can create/edit products |
| FR-06 | A user can create a supplier purchase with items |
| FR-07 | A user can record a supplier payment |
| FR-08 | The system supports automatic FIFO allocation |
| FR-09 | The system supports manual allocation |
| FR-10 | Supplier balances are calculated from records |
| FR-11 | A user can create/edit customers |
| FR-12 | A user can create a customer invoice |
| FR-13 | A user can record a customer payment |
| FR-14 | Customer balances are recalculated |
| FR-15 | Dashboard and reports show financial summaries |
| FR-16 | User can switch business and sign out |

## 5. Non-functional requirements

- **Security:** RLS, authenticated RPC functions, public publishable key only
- **Accuracy:** PostgreSQL `NUMERIC`, database-calculated totals
- **Usability:** Material 3 screens, validation, loading/error/empty states
- **Maintainability:** Separate models, providers, repository, router, features
- **Portability:** Android-first Flutter application
- **Privacy:** No secret/service-role key in the application
- **Reliability:** Database transactions and constraints

## 6. System architecture

```text
Flutter UI
  -> Riverpod providers
  -> CredTrackRepository
  -> supabase_flutter
  -> Supabase Auth / PostgreSQL
  -> RLS and SECURITY DEFINER RPC functions
```

The application uses:

- `go_router` for routes
- Riverpod for state and asynchronous server data
- Repository pattern for Supabase calls
- Material 3 for UI
- `fl_chart` for monthly purchase chart

## 7. Database design

The assignment schema is:

```text
flutter_app/supabase/assignment_schema.sql
```

Core tables:

- `profiles`
- `businesses`
- `business_members`
- `suppliers`
- `products`
- `purchases`
- `purchase_items`
- `payments`
- `payment_allocations`
- `customers`
- `customer_invoices`
- `customer_invoice_items`
- `customer_invoice_payments`

Important relationships:

- Businesses have an owner and members
- Suppliers, products, purchases, customers and invoices belong to a business
- Purchase items belong to a purchase
- Payment allocations join a payment and purchase
- Customer invoice items belong to a customer invoice
- Customer invoice payments belong to an invoice

Derived views:

- `purchase_balances`
- `supplier_balances`
- `customer_invoice_balances`
- `product_stock`

## 8. Business rules

### Supplier payment allocation

The database `record_payment` function:

- Requires a writer role
- Validates supplier and business
- Creates the payment
- Applies automatic FIFO allocation by purchase date and creation time
- Supports manual allocation
- Allows unallocated payment credit
- Prevents allocations greater than payment or purchase outstanding

### Purchase totals

Purchase totals are calculated from purchase-item generated line totals.

### Customer invoices

Customer invoices:

- Calculate subtotal and total in PostgreSQL
- Store paid amount
- Recalculate status after payment
- Prevent payment above outstanding amount

### Inventory

The assignment `product_stock` view derives stock by matching product names:

```text
stock = purchases - sent customer invoices
```

This is a core assignment implementation. Advanced serial/warranty behavior
from the original React Native application is not included.

## 9. UI design

The application uses a consistent navy/indigo Material 3 theme.

Main screens:

- Login and registration
- Business creation and selection
- Dashboard
- Suppliers
- Purchases
- Payments
- Products
- Customers
- Customer invoices
- Reports
- Settings

The UI includes:

- Loading indicators
- Empty states
- Validation
- Error snackbars
- Confirmation-friendly destructive controls
- Responsive single-column layouts

## 10. Implementation details

### Authentication

`supabase_flutter` is initialized using:

```dart
Supabase.initialize(
  url: String.fromEnvironment('SUPABASE_URL'),
  publishableKey:
      String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY'),
);
```

Credentials are passed through `--dart-define`.

### State management

Riverpod providers expose:

- Authentication state
- Selected business
- Businesses
- Suppliers
- Products
- Purchases
- Payments
- Customers
- Invoices
- Dashboard summary
- Monthly purchase chart

### Navigation

The router redirects:

- Unauthenticated users to `/login`
- Authenticated users without a business to `/business`
- Authenticated users with a business to the main shell

## 11. Security

The assignment schema:

- Enables RLS on all business-owned tables
- Uses `auth.uid()`
- Uses role helper functions
- Uses `SECURITY DEFINER` financial RPC functions
- Revokes broad table/function privileges
- Grants only required operations

The Flutter app uses only the public publishable key.

The secret/service-role key is not included.

## 12. Testing strategy

Testing includes:

- Static analysis
- Dart unit tests
- Manual Supabase integration testing
- Android release build validation

### Actual automated results

At the time of implementation:

- `flutter analyze`: **No issues found**
- `flutter test`: **2 tests passed**
- Release APK build: **Pending/verify after Gradle completion**

Do not claim the Supabase database is configured until the SQL has been
executed and integration tests have been run.

### Test cases

| ID | Test | Expected result | Actual status |
|---|---|---|---|
| TC-01 | Register account | Account created | Manual pending |
| TC-02 | Sign in | Session created | Manual pending |
| TC-03 | Create business | Business and owner membership created | Manual pending |
| TC-04 | Create supplier | Supplier visible only in business | Manual pending |
| TC-05 | Create purchase | Total and balance calculated | Manual pending |
| TC-06 | Automatic payment | Oldest purchases allocated FIFO | Manual pending |
| TC-07 | Manual payment | Selected purchases allocated | Manual pending |
| TC-08 | Create customer invoice | Total calculated | Manual pending |
| TC-09 | Customer payment | Paid/outstanding recalculated | Manual pending |
| TC-10 | Different business | Data isolation enforced | Manual pending |

## 13. Problems encountered and solutions

### Flutter/Dart package API differences

The installed Flutter 3.29 / Dart 3.7 package versions changed some APIs.
The application was adjusted to use current `DropdownButtonFormField`,
Supabase client, and publishable-key APIs.

### Windows disk and temporary-file constraints

The C: drive had limited free space and Flutter temporary compilation files
failed. The project used a short temporary directory on D: for test/build
commands.

### Original live database

The original database was intentionally not accessed or modified. A separate
assignment schema was generated for the new project.

## 14. Limitations

- Advanced React Native features such as quotations, warranties, serial
  scanning, partner logos, and detailed online orders are not included
- The assignment database schema must be executed manually
- Supabase integration tests depend on SQL execution
- No screenshot evidence is included until the app is run on an Android device
- The report must receive student details and actual build/test evidence

## 15. Future improvements

- Add quotations and PDF generation
- Add barcode/serial tracking
- Add warranty claims and returns
- Add online order tracking
- Add team invitations and role management
- Add offline synchronization
- Add automated Supabase integration tests
- Add screenshot and accessibility tests

## 16. Conclusion

The Flutter implementation provides the requested core assignment workflow:
authentication, business setup, dashboard, suppliers, products, purchases,
supplier payments, customers, customer invoices, reports, and settings.

The database schema is separate from the original live database and preserves
core financial rules. It must be executed in the new Supabase project before
integration testing.

## 17. References

- Flutter documentation: https://docs.flutter.dev/
- Dart documentation: https://dart.dev/
- Supabase documentation: https://supabase.com/docs
- Supabase Flutter: https://pub.dev/packages/supabase_flutter
- Riverpod: https://riverpod.dev/
- GoRouter: https://pub.dev/packages/go_router
- PostgreSQL documentation: https://www.postgresql.org/docs/

## 18. Screenshot checklist

Capture these screenshots from the running Android application:

- [ ] Login
- [ ] Registration
- [ ] Business creation
- [ ] Business selection
- [ ] Dashboard
- [ ] Supplier list
- [ ] Add/edit supplier
- [ ] Product list
- [ ] Add/edit product
- [ ] Purchase form
- [ ] Purchase list
- [ ] Payment form
- [ ] Automatic FIFO allocation selection
- [ ] Manual allocation selection
- [ ] Payment history
- [ ] Customer list
- [ ] Add/edit customer
- [ ] Invoice form
- [ ] Invoice list
- [ ] Customer payment form
- [ ] Reports
- [ ] Settings
- [ ] Sign out

Also capture:

- [ ] Supabase SQL Editor showing successful schema execution
- [ ] Supabase table list
- [ ] Supabase RLS enabled for core tables
