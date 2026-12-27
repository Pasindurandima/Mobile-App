import 'package:supabase_flutter/supabase_flutter.dart';

import '../models/models.dart';

class CredTrackRepository {
  CredTrackRepository(this.client);

  final SupabaseClient client;

  String get userId => client.auth.currentUser!.id;

  Future<List<BusinessMembership>> getBusinesses() async {
    final rows = await client
        .from('business_members')
        .select('role, businesses(*)')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('joined_at');
    return (rows as List)
        .map(
          (row) => BusinessMembership(
            business: Business.fromMap(
              Map<String, dynamic>.from(row['businesses'] as Map),
            ),
            role: row['role'] as String,
          ),
        )
        .toList();
  }

  Future<String> createBusiness({
    required String name,
    required String currency,
    String? phone,
    String? address,
  }) async {
    final response = await client.rpc(
      'create_business',
      params: {
        'p_name': name,
        'p_currency': currency,
        'p_phone': phone,
        'p_address': address,
      },
    );
    return response as String;
  }

  Future<Business> getBusiness(String id) async {
    final row =
        await client.from('businesses').select().eq('id', id).maybeSingle();
    return Business.fromMap(Map<String, dynamic>.from(row as Map));
  }

  Future<void> updateBusiness({
    required String id,
    required String name,
    required String currency,
    String? phone,
    String? address,
  }) async {
    await client
        .from('businesses')
        .update({
          'business_name': name,
          'currency_code': currency,
          'phone': phone,
          'address': address,
        })
        .eq('id', id);
  }

  Future<List<Supplier>> getSuppliers(String businessId) async {
    final rows = await client
        .from('supplier_balances')
        .select()
        .eq('business_id', businessId)
        .order('supplier_name');
    return (rows as List)
        .map((row) => Supplier.fromMap(Map<String, dynamic>.from(row as Map)))
        .toList();
  }

  Future<void> createSupplier({
    required String businessId,
    required String name,
    String? phone,
    String? address,
    String? notes,
  }) async {
    await client.from('suppliers').insert({
      'business_id': businessId,
      'supplier_name': name,
      'phone': phone,
      'address': address,
      'notes': notes,
    });
  }

  Future<void> updateSupplier({
    required String id,
    required String name,
    String? phone,
    String? address,
    String? notes,
    required bool isActive,
  }) async {
    await client
        .from('suppliers')
        .update({
          'supplier_name': name,
          'phone': phone,
          'address': address,
          'notes': notes,
          'is_active': isActive,
        })
        .eq('id', id);
  }

  Future<List<Product>> getProducts(String businessId) async {
    final rows = await client
        .from('product_stock')
        .select()
        .eq('business_id', businessId)
        .order('product_name');
    return (rows as List)
        .map((row) => Product.fromMap(Map<String, dynamic>.from(row as Map)))
        .toList();
  }

  Future<void> createProduct({
    required String businessId,
    required String name,
    String? unit,
    double? cost,
    double? selling,
    double? reorder,
  }) async {
    await client.from('products').insert({
      'business_id': businessId,
      'product_name': name,
      'unit': unit,
      'cost_price': cost,
      'selling_price': selling,
      'reorder_level': reorder,
    });
  }

  Future<void> updateProduct({
    required String id,
    required String name,
    String? unit,
    double? cost,
    double? selling,
    double? reorder,
    required bool isActive,
  }) async {
    await client
        .from('products')
        .update({
          'product_name': name,
          'unit': unit,
          'cost_price': cost,
          'selling_price': selling,
          'reorder_level': reorder,
          'is_active': isActive,
        })
        .eq('id', id);
  }

  Future<List<Purchase>> getPurchases(String businessId) async {
    final rows = await client
        .from('purchase_balances')
        .select()
        .eq('business_id', businessId)
        .order('purchase_date', ascending: false);
    final suppliers = await getSuppliers(businessId);
    final names = {
      for (final supplier in suppliers) supplier.id: supplier.name,
    };
    return (rows as List)
        .map(
          (row) => Purchase.fromMap(
            Map<String, dynamic>.from(row as Map),
            names[row['supplier_id']] ?? 'Supplier',
          ),
        )
        .toList();
  }

  Future<String> createPurchase({
    required String businessId,
    required String supplierId,
    required String invoiceNumber,
    required String date,
    String? dueDate,
    String? notes,
    required List<PurchaseItemDraft> items,
  }) async {
    final response = await client.rpc(
      'create_purchase',
      params: {
        'p_business': businessId,
        'p_supplier': supplierId,
        'p_invoice': invoiceNumber,
        'p_date': date,
        'p_due': dueDate,
        'p_notes': notes,
        'p_items':
            items
                .map(
                  (item) => {
                    'product_name': item.name,
                    'quantity': item.quantity,
                    'unit_price': item.price,
                  },
                )
                .toList(),
      },
    );
    return response as String;
  }

  Future<List<Payment>> getPayments(String businessId) async {
    final rows = await client
        .from('payments')
        .select('*, suppliers(supplier_name)')
        .eq('business_id', businessId)
        .order('payment_date', ascending: false);
    return (rows as List)
        .map((row) => Payment.fromMap(Map<String, dynamic>.from(row as Map)))
        .toList();
  }

  Future<String> recordPayment({
    required String businessId,
    required String supplierId,
    required double amount,
    required String method,
    required DateTime date,
    String? reference,
    String? notes,
    required String mode,
    required List<AllocationDraft> allocations,
  }) async {
    final response = await client.rpc(
      'record_payment',
      params: {
        'p_business': businessId,
        'p_supplier': supplierId,
        'p_amount': amount,
        'p_method': method,
        'p_date': date.toUtc().toIso8601String(),
        'p_reference': reference,
        'p_notes': notes,
        'p_mode': mode,
        'p_allocations':
            allocations
                .map(
                  (allocation) => {
                    'purchase_id': allocation.purchaseId,
                    'amount': allocation.amount,
                  },
                )
                .toList(),
      },
    );
    return response as String;
  }

  Future<List<Customer>> getCustomers(String businessId) async {
    final rows = await client
        .from('customers')
        .select()
        .eq('business_id', businessId)
        .order('customer_name');
    return (rows as List)
        .map((row) => Customer.fromMap(Map<String, dynamic>.from(row as Map)))
        .toList();
  }

  Future<void> createCustomer({
    required String businessId,
    required String name,
    String? phone,
    String? email,
    String? address,
    String? notes,
  }) async {
    await client.from('customers').insert({
      'business_id': businessId,
      'customer_name': name,
      'phone': phone,
      'email': email,
      'address': address,
      'notes': notes,
    });
  }

  Future<void> updateCustomer({
    required String id,
    required String name,
    String? phone,
    String? email,
    String? address,
    String? notes,
  }) async {
    await client
        .from('customers')
        .update({
          'customer_name': name,
          'phone': phone,
          'email': email,
          'address': address,
          'notes': notes,
        })
        .eq('id', id);
  }

  Future<List<CustomerInvoice>> getInvoices(String businessId) async {
    final rows = await client
        .from('customer_invoices')
        .select('*, customers(customer_name)')
        .eq('business_id', businessId)
        .order('invoice_date', ascending: false);
    return (rows as List)
        .map(
          (row) =>
              CustomerInvoice.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<String> createInvoice({
    required String businessId,
    required String customerId,
    required String date,
    required String dueDate,
    required double discount,
    String? notes,
    required List<PurchaseItemDraft> items,
  }) async {
    final response = await client.rpc(
      'create_customer_invoice',
      params: {
        'p_business': businessId,
        'p_customer': customerId,
        'p_date': date,
        'p_due': dueDate,
        'p_discount': discount,
        'p_notes': notes,
        'p_items':
            items
                .map(
                  (item) => {
                    'product_name': item.name,
                    'quantity': item.quantity,
                    'unit_price': item.price,
                  },
                )
                .toList(),
      },
    );
    return response as String;
  }

  Future<String> recordInvoicePayment({
    required String invoiceId,
    required double amount,
    required String method,
    required String date,
    String? reference,
  }) async {
    final response = await client.rpc(
      'record_customer_invoice_payment',
      params: {
        'p_invoice': invoiceId,
        'p_amount': amount,
        'p_method': method,
        'p_date': date,
        'p_reference': reference,
      },
    );
    return response as String;
  }

  Future<DashboardSummary> getDashboardSummary(String businessId) async {
    final response = await client.rpc(
      'dashboard_summary',
      params: {'p_business': businessId},
    );
    final rows = List<Map<String, dynamic>>.from(response as List);
    return DashboardSummary.fromMap(rows.first);
  }

  Future<List<Map<String, dynamic>>> getPurchasesForChart(
    String businessId,
  ) async {
    final rows = await client
        .from('purchases')
        .select('purchase_date, total_amount')
        .eq('business_id', businessId)
        .order('purchase_date');
    return (rows as List)
        .map((row) => Map<String, dynamic>.from(row as Map))
        .toList();
  }

  Future<Map<String, dynamic>> getProfile() async {
    final row =
        await client.from('profiles').select().eq('id', userId).maybeSingle();
    return Map<String, dynamic>.from(row as Map);
  }

  Future<void> updateProfile(String fullName) async {
    await client
        .from('profiles')
        .update({'full_name': fullName})
        .eq('id', userId);
  }

  Future<void> signOut() async {
    await client.auth.signOut();
  }
}
