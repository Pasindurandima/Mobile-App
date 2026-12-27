import 'package:supabase_flutter/supabase_flutter.dart';

import 'quotation.dart';

class QuotationRepository {
  QuotationRepository(this.client);

  final SupabaseClient client;

  Future<List<Quotation>> getQuotations(String businessId) async {
    final rows = await client
        .from('quotations')
        .select('*, customers(customer_name)')
        .eq('business_id', businessId)
        .order('quotation_date', ascending: false)
        .order('created_at', ascending: false);
    return (rows as List)
        .map(
          (row) => Quotation.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<Quotation?> getQuotation(String id) async {
    final row =
        await client
            .from('quotations')
            .select('*, customers(customer_name)')
            .eq('id', id)
            .maybeSingle();
    if (row == null) return null;

    final itemRows = await client
        .from('quotation_items')
        .select()
        .eq('quotation_id', id)
        .order('line_no');
    final items =
        (itemRows as List)
            .map(
              (item) => QuotationItem.fromMap(
                Map<String, dynamic>.from(item as Map),
              ),
            )
            .toList();
    return Quotation.fromMap(
      Map<String, dynamic>.from(row),
      items: items,
    );
  }

  Future<List<Map<String, dynamic>>> getCustomers(String businessId) async {
    final rows = await client
        .from('customers')
        .select('id, customer_name')
        .eq('business_id', businessId)
        .order('customer_name');
    return (rows as List)
        .map((row) => Map<String, dynamic>.from(row as Map))
        .toList();
  }

  Future<String> createQuotation({
    required String businessId,
    required String customerId,
    required String date,
    String? validUntil,
    required double discount,
    String? notes,
    required List<QuotationItemDraft> items,
  }) async {
    final response = await client.rpc(
      'create_quotation',
      params: {
        'p_business': businessId,
        'p_customer': customerId,
        'p_date': date,
        'p_valid_until': validUntil,
        'p_discount': discount,
        'p_notes': notes,
        'p_items': items.map((item) => item.toMap()).toList(),
      },
    );
    return response as String;
  }

  Future<void> updateQuotation({
    required String quotationId,
    required String customerId,
    required String date,
    String? validUntil,
    required double discount,
    String? notes,
    required List<QuotationItemDraft> items,
  }) async {
    await client.rpc(
      'update_quotation',
      params: {
        'p_quotation': quotationId,
        'p_customer': customerId,
        'p_date': date,
        'p_valid_until': validUntil,
        'p_discount': discount,
        'p_notes': notes,
        'p_items': items.map((item) => item.toMap()).toList(),
      },
    );
  }

  Future<void> setStatus(String quotationId, String status) async {
    await client.rpc(
      'set_quotation_status',
      params: {'p_quotation': quotationId, 'p_status': status},
    );
  }

  Future<void> deleteQuotation(String quotationId) async {
    await client.rpc(
      'delete_quotation',
      params: {'p_quotation': quotationId},
    );
  }
}
