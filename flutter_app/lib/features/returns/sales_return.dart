class SalesReturn {
  const SalesReturn({
    required this.id,
    required this.businessId,
    required this.invoiceId,
    required this.number,
    required this.status,
    required this.createdAt,
    this.notes,
    this.invoiceNumber,
    this.customerName,
    this.items = const [],
  });

  final String id;
  final String businessId;
  final String invoiceId;
  final String number;
  final String status;
  final String createdAt;
  final String? notes;
  final String? invoiceNumber;
  final String? customerName;
  final List<SalesReturnItem> items;

  factory SalesReturn.fromMap(
    Map<String, dynamic> map, {
    List<SalesReturnItem> items = const [],
  }) {
    final invoice = map['customer_invoices'];
    final customer =
        invoice is Map<String, dynamic> ? invoice['customers'] : null;
    return SalesReturn(
      id: map['id'] as String,
      businessId: map['business_id'] as String,
      invoiceId: map['invoice_id'] as String,
      number: map['return_number'] as String,
      status: map['status'] as String,
      createdAt: map['created_at'] as String,
      notes: map['notes'] as String?,
      invoiceNumber:
          invoice is Map<String, dynamic>
              ? invoice['invoice_number'] as String?
              : null,
      customerName:
          customer is Map<String, dynamic>
              ? customer['customer_name'] as String?
              : null,
      items: items,
    );
  }
}

class SalesReturnItem {
  const SalesReturnItem({
    required this.id,
    required this.invoiceItemId,
    required this.productName,
    required this.quantity,
    required this.reason,
  });

  final String id;
  final String invoiceItemId;
  final String productName;
  final double quantity;
  final String reason;

  factory SalesReturnItem.fromMap(Map<String, dynamic> map) => SalesReturnItem(
    id: map['id'] as String,
    invoiceItemId: map['invoice_item_id'] as String,
    productName: map['product_name'] as String,
    quantity: (map['quantity'] as num).toDouble(),
    reason: map['reason'] as String,
  );
}

class SalesReturnItemDraft {
  SalesReturnItemDraft({
    required this.invoiceItemId,
    required this.quantity,
    required this.reason,
  });

  final String invoiceItemId;
  final double quantity;
  final String reason;

  Map<String, dynamic> toMap() => {
    'invoice_item_id': invoiceItemId,
    'quantity': quantity,
    'reason': reason.trim(),
  };
}
