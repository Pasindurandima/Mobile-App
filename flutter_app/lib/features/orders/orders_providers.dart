import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../providers/app_providers.dart';

final onlineOrdersProvider =
    FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
      final businessId = await ref.watch(selectedBusinessProvider.future);
      if (businessId == null) return [];
      final rows = await Supabase.instance.client
          .from('online_orders')
          .select(
            'id, business_id, order_number, customer_name, customer_phone, '
            'customer_email, status, total_amount, notes, created_at, '
            'online_order_items(id, product_id, product_name, quantity, unit_price, line_total)',
          )
          .eq('business_id', businessId)
          .order('created_at', ascending: false);
      return (rows as List)
          .map((row) => Map<String, dynamic>.from(row as Map))
          .toList();
    });
