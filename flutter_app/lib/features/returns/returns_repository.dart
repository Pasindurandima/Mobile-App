import 'package:supabase_flutter/supabase_flutter.dart';

import 'sales_return.dart';

class ReturnsRepository {
  ReturnsRepository(this.client);

  final SupabaseClient client;

  Future<List<SalesReturn>> getReturns(String businessId) async {
    final rows = await client
        .from('sales_returns')
        .select(
          '*, customer_invoices(invoice_number, customers(customer_name))',
        )
        .eq('business_id', businessId)
        .order('created_at', ascending: false);
    return (rows as List)
        .map(
          (row) => SalesReturn.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<SalesReturn?> getReturn(String id) async {
    final row =
        await client
            .from('sales_returns')
            .select(
              '*, customer_invoices(invoice_number, customers(customer_name))',
            )
            .eq('id', id)
            .maybeSingle();
    if (row == null) return null;
    final itemRows = await client
        .from('sales_return_items')
        .select()
        .eq('return_id', id)
        .order('created_at');
    return SalesReturn.fromMap(
      Map<String, dynamic>.from(row),
      items:
          (itemRows as List)
              .map(
                (item) => SalesReturnItem.fromMap(
                  Map<String, dynamic>.from(item as Map),
                ),
              )
              .toList(),
    );
  }

  Future<List<Map<String, dynamic>>> getInvoiceItems(String invoiceId) async {
    final rows = await client
        .from('customer_invoice_items')
        .select('id, product_name, quantity, unit_price, line_total')
        .eq('invoice_id', invoiceId)
        .order('line_no');
    return (rows as List)
        .map((row) => Map<String, dynamic>.from(row as Map))
        .toList();
  }

  Future<String> createReturn({
    required String invoiceId,
    required List<SalesReturnItemDraft> items,
    String? notes,
  }) async {
    final result = await client.rpc(
      'create_sales_return',
      params: {
        'p_invoice': invoiceId,
        'p_notes': notes,
        'p_items': items.map((item) => item.toMap()).toList(),
      },
    );
    return result as String;
  }

  Future<void> setStatus(String id, String status) async {
    await client.rpc(
      'set_sales_return_status',
      params: {'p_return': id, 'p_status': status},
    );
  }
}
