import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/auth_page.dart';
import '../features/business/business_page.dart';
import '../features/customers/customers_page.dart';
import '../features/due/due_page.dart';
import '../features/home/app_shell.dart';
import '../features/income/income_page.dart';
import '../features/invoices/invoices_page.dart';
import '../features/products/products_page.dart';
import '../features/reports/reports_page.dart';
import '../features/settings/settings_page.dart';
import '../features/suppliers/suppliers_page.dart';
import '../providers/app_providers.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final auth = ref.watch(authStateProvider);
  final selected = ref.watch(selectedBusinessProvider);

  return GoRouter(
    initialLocation: '/home',
    redirect: (context, state) {
      if (auth.isLoading || selected.isLoading) return null;

      final loggedIn = auth.value != null;
      final hasBusiness = selected.value != null;
      final path = state.uri.path;

      if (!loggedIn) {
        return path == '/login' ? null : '/login';
      }
      if (!hasBusiness) {
        return path == '/business' ? null : '/business';
      }
      if (path == '/login' || path == '/business') {
        return '/home';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (context, state) => const AuthPage()),
      GoRoute(
        path: '/business',
        builder: (context, state) => const BusinessPage(),
      ),
      GoRoute(path: '/home', builder: (context, state) => const AppShell()),
      GoRoute(
        path: '/suppliers',
        builder:
            (context, state) => const FeatureScaffold(
              title: 'Suppliers',
              child: SuppliersPage(),
            ),
      ),
      GoRoute(
        path: '/products',
        builder:
            (context, state) =>
                const FeatureScaffold(title: 'Products', child: ProductsPage()),
      ),
      GoRoute(
        path: '/customers',
        builder:
            (context, state) => const FeatureScaffold(
              title: 'Customers',
              child: CustomersPage(),
            ),
      ),
      GoRoute(
        path: '/due',
        builder:
            (context, state) => const FeatureScaffold(
              title: 'Payment calendar',
              child: DuePage(),
            ),
      ),
      GoRoute(
        path: '/income',
        builder:
            (context, state) => const FeatureScaffold(
              title: 'Money received',
              child: IncomePage(),
            ),
      ),
      GoRoute(
        path: '/invoices',
        builder:
            (context, state) => const FeatureScaffold(
              title: 'Customer invoices',
              child: InvoicesPage(),
            ),
      ),
      GoRoute(
        path: '/reports',
        builder:
            (context, state) =>
                const FeatureScaffold(title: 'Reports', child: ReportsPage()),
      ),
      GoRoute(
        path: '/settings',
        builder:
            (context, state) =>
                const FeatureScaffold(title: 'Settings', child: SettingsPage()),
      ),
    ],
  );
});

class FeatureScaffold extends StatelessWidget {
  const FeatureScaffold({super.key, required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Scaffold(appBar: AppBar(title: Text(title)), body: child);
  }
}
