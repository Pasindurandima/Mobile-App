import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../providers/app_providers.dart';

final inventoryProductsProvider =
    FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
      final businessId = await ref.watch(selectedBusinessProvider.future);
      if (businessId == null) return [];
      final rows = await Supabase.instance.client
          .from('product_stock')
          .select()
          .eq('business_id', businessId)
          .order('product_name');
      return (rows as List)
          .map((row) => Map<String, dynamic>.from(row as Map))
          .toList();
    });

final stockMovementsProvider =
    FutureProvider.autoDispose.family<List<Map<String, dynamic>>, String>((
      ref,
      businessId,
    ) async {
      final rows = await Supabase.instance.client
          .from('inventory_movements')
          .select(
            'id, product_id, quantity_change, reason, movement_type, created_at, '
            'products(product_name)',
          )
          .eq('business_id', businessId)
          .order('created_at', ascending: false)
          .limit(50);
      return (rows as List)
          .map((row) => Map<String, dynamic>.from(row as Map))
          .toList();
    });
