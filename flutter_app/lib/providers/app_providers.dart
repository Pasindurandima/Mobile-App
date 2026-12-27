import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../models/models.dart';
import '../services/credtrack_repository.dart';

const _selectedBusinessKey = 'credtrack.selected_business';

final supabaseProvider = Provider<SupabaseClient>(
  (ref) => Supabase.instance.client,
);

final repositoryProvider = Provider<CredTrackRepository>(
  (ref) => CredTrackRepository(ref.watch(supabaseProvider)),
);

final authStateProvider = StreamProvider<Session?>((ref) async* {
  final auth = ref.watch(supabaseProvider).auth;
  yield auth.currentSession;
  yield* auth.onAuthStateChange.map((event) => event.session);
});

class SelectedBusinessNotifier extends AsyncNotifier<String?> {
  @override
  Future<String?> build() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_selectedBusinessKey);
  }

  Future<void> select(String id) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_selectedBusinessKey, id);
    state = AsyncData(id);
  }

  Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_selectedBusinessKey);
    state = const AsyncData(null);
  }
}

final selectedBusinessProvider =
    AsyncNotifierProvider<SelectedBusinessNotifier, String?>(
      SelectedBusinessNotifier.new,
    );

Future<String?> _businessId(Ref ref) async =>
    ref.watch(selectedBusinessProvider.future);

final membershipsProvider = FutureProvider<List<BusinessMembership>>((
  ref,
) async {
  return ref.watch(repositoryProvider).getBusinesses();
});

final currentBusinessProvider = FutureProvider<Business?>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return null;
  return ref.watch(repositoryProvider).getBusiness(id);
});

final suppliersProvider = FutureProvider<List<Supplier>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getSuppliers(id);
});

final productsProvider = FutureProvider<List<Product>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getProducts(id);
});

final purchasesProvider = FutureProvider<List<Purchase>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getPurchases(id);
});

final paymentsProvider = FutureProvider<List<Payment>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getPayments(id);
});

final customersProvider = FutureProvider<List<Customer>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getCustomers(id);
});

final invoicesProvider = FutureProvider<List<CustomerInvoice>>((ref) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  return ref.watch(repositoryProvider).getInvoices(id);
});

final dashboardProvider = FutureProvider<DashboardSummary>((ref) async {
  final id = await _businessId(ref);
  if (id == null) {
    return const DashboardSummary(
      supplierOutstanding: 0,
      customerOutstanding: 0,
      totalPurchases: 0,
      supplierPayments: 0,
      customerInvoices: 0,
      customerPaid: 0,
    );
  }
  return ref.watch(repositoryProvider).getDashboardSummary(id);
});

final monthlyPurchasesProvider = FutureProvider<List<MonthlyPoint>>((
  ref,
) async {
  final id = await _businessId(ref);
  if (id == null) return [];
  final rows = await ref.watch(repositoryProvider).getPurchasesForChart(id);
  final totals = <String, double>{};
  for (final row in rows) {
    final date = DateTime.tryParse(row['purchase_date'] as String);
    if (date == null) continue;
    final key = '${date.year}-${date.month.toString().padLeft(2, '0')}';
    totals[key] = (totals[key] ?? 0) + (row['total_amount'] as num).toDouble();
  }
  final keys = totals.keys.toList()..sort();
  return keys.map((key) => MonthlyPoint(key, totals[key] ?? 0)).toList();
});

final profileProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  return ref.watch(repositoryProvider).getProfile();
});
