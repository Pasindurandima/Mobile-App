class Quotation {
  const Quotation({
    required this.id,
    required this.businessId,
    required this.customerId,
    required this.customerName,
    required this.number,
    required this.date,
    this.validUntil,
    required this.subtotal,
    required this.discount,
    required this.total,
    required this.status,
    this.notes,
    this.items = const [],
  });

  final String id;
  final String businessId;
  final String customerId;
  final String customerName;
  final String number;
  final String date;
  final String? validUntil;
  final double subtotal;
  final double discount;
  final double total;
  final String status;
  final String? notes;
  final List<QuotationItem> items;

  bool get isEditable => status == 'draft';

  factory Quotation.fromMap(
    Map<String, dynamic> map, {
    List<QuotationItem> items = const [],
  }) {
    final customer = map['customers'];
    return Quotation(
      id: map['id'] as String,
      businessId: map['business_id'] as String,
      customerId: map['customer_id'] as String,
      customerName:
          customer is Map<String, dynamic>
              ? (customer['customer_name'] as String? ?? 'Customer')
              : 'Customer',
      number: map['quotation_number'] as String,
      date: map['quotation_date'] as String,
      validUntil: map['valid_until'] as String?,
      subtotal: (map['subtotal'] as num).toDouble(),
      discount: (map['discount_amount'] as num).toDouble(),
      total: (map['total_amount'] as num).toDouble(),
      status: map['status'] as String,
      notes: map['notes'] as String?,
      items: items,
    );
  }
}

class QuotationItem {
  const QuotationItem({
    required this.name,
    required this.quantity,
    required this.unitPrice,
    required this.lineTotal,
  });

  final String name;
  final double quantity;
  final double unitPrice;
  final double lineTotal;

  factory QuotationItem.fromMap(Map<String, dynamic> map) => QuotationItem(
    name: map['product_name'] as String,
    quantity: (map['quantity'] as num).toDouble(),
    unitPrice: (map['unit_price'] as num).toDouble(),
    lineTotal: (map['line_total'] as num).toDouble(),
  );
}

class QuotationItemDraft {
  QuotationItemDraft({
    required this.name,
    required this.quantity,
    required this.unitPrice,
  });

  String name;
  double quantity;
  double unitPrice;

  double get total => quantity * unitPrice;

  Map<String, dynamic> toMap() => {
    'product_name': name.trim(),
    'quantity': quantity,
    'unit_price': unitPrice,
  };
}
