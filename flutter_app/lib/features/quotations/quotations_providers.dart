import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../providers/app_providers.dart';
import 'quotation.dart';
import 'quotation_repository.dart';

final quotationRepositoryProvider = Provider<QuotationRepository>(
  (ref) => QuotationRepository(ref.watch(supabaseProvider)),
);

final quotationsProvider = FutureProvider<List<Quotation>>((ref) async {
  final businessId = await ref.watch(selectedBusinessProvider.future);
  if (businessId == null) return [];
  return ref.watch(quotationRepositoryProvider).getQuotations(businessId);
});

final quotationDetailProvider = FutureProvider.family<Quotation?, String>((
  ref,
  id,
) {
  return ref.watch(quotationRepositoryProvider).getQuotation(id);
});

final quotationCustomersProvider =
    FutureProvider<List<Map<String, dynamic>>>((ref) async {
      final businessId = await ref.watch(selectedBusinessProvider.future);
      if (businessId == null) return [];
      return ref
          .watch(quotationRepositoryProvider)
          .getCustomers(businessId);
    });
