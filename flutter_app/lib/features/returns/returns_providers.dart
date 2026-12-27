import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../providers/app_providers.dart';
import 'sales_return.dart';
import 'returns_repository.dart';

final returnsRepositoryProvider = Provider<ReturnsRepository>(
  (ref) => ReturnsRepository(ref.watch(supabaseProvider)),
);

final returnsProvider = FutureProvider<List<SalesReturn>>((ref) async {
  final businessId = await ref.watch(selectedBusinessProvider.future);
  if (businessId == null) return [];
  return ref.watch(returnsRepositoryProvider).getReturns(businessId);
});

final salesReturnProvider = FutureProvider.family<SalesReturn?, String>((
  ref,
  id,
) {
  return ref.watch(returnsRepositoryProvider).getReturn(id);
});
