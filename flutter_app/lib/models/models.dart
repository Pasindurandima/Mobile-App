class Business {
  const Business({
    required this.id,
    required this.name,
    required this.currencyCode,
    this.phone,
    this.address,
  });

  final String id;
  final String name;
  final String currencyCode;
  final String? phone;
  final String? address;

  factory Business.fromMap(Map<String, dynamic> map) => Business(
    id: map['id'] as String,
    name: map['business_name'] as String,
    currencyCode: (map['currency_code'] as String?) ?? 'LKR',
    phone: map['phone'] as String?,
    address: map['address'] as String?,
  );
}

class BusinessMembership {
  const BusinessMembership({required this.business, required this.role});

  final Business business;
  final String role;
}

class Supplier {
  const Supplier({
    required this.id,
    required this.name,
    this.phone,
    this.address,
    this.notes,
    required this.isActive,
    this.outstanding = 0,
  });

  final String id;
  final String name;
  final String? phone;
  final String? address;
  final String? notes;
  final bool isActive;
  final double outstanding;

  factory Supplier.fromMap(Map<String, dynamic> map) => Supplier(
    id: map['id'] as String,
    name: map['supplier_name'] as String,
    phone: map['phone'] as String?,
    address: map['address'] as String?,
    notes: map['notes'] as String?,
    isActive: (map['is_active'] as bool?) ?? true,
    outstanding: (map['outstanding'] as num?)?.toDouble() ?? 0,
  );
}

class Product {
  const Product({
    required this.id,
    required this.name,
    this.unit,
    this.costPrice,
    this.sellingPrice,
    this.reorderLevel,
    required this.isActive,
    required this.stock,
  });

  final String id;
  final String name;
  final String? unit;
  final double? costPrice;
  final double? sellingPrice;
  final double? reorderLevel;
  final bool isActive;
  final double stock;

  factory Product.fromMap(Map<String, dynamic> map) => Product(
    id: (map['product_id'] ?? map['id']) as String,
    name: map['product_name'] as String,
    unit: map['unit'] as String?,
    costPrice: (map['cost_price'] as num?)?.toDouble(),
    sellingPrice: (map['selling_price'] as num?)?.toDouble(),
    reorderLevel: (map['reorder_level'] as num?)?.toDouble(),
    isActive: (map['is_active'] as bool?) ?? true,
    stock: (map['stock_quantity'] as num?)?.toDouble() ?? 0,
  );
}

class Purchase {
  const Purchase({
    required this.id,
    required this.supplierId,
    required this.supplierName,
    required this.invoiceNumber,
    required this.purchaseDate,
    this.dueDate,
    required this.total,
    required this.paid,
    required this.outstanding,
  });

  final String id;
  final String supplierId;
  final String supplierName;
  final String invoiceNumber;
  final String purchaseDate;
  final String? dueDate;
  final double total;
  final double paid;
  final double outstanding;

  factory Purchase.fromMap(Map<String, dynamic> map, String supplierName) =>
      Purchase(
        id: map['purchase_id'] as String,
        supplierId: map['supplier_id'] as String,
        supplierName: supplierName,
        invoiceNumber: map['invoice_number'] as String,
        purchaseDate: map['purchase_date'] as String,
        dueDate: map['due_date'] as String?,
        total: (map['total_amount'] as num).toDouble(),
        paid: (map['paid_amount'] as num).toDouble(),
        outstanding: (map['outstanding'] as num).toDouble(),
      );
}

class Payment {
  const Payment({
    required this.id,
    required this.supplierName,
    required this.amount,
    required this.method,
    required this.date,
    required this.status,
    this.reference,
  });

  final String id;
  final String supplierName;
  final double amount;
  final String method;
  final String date;
  final String status;
  final String? reference;

  factory Payment.fromMap(Map<String, dynamic> map) => Payment(
    id: map['id'] as String,
    supplierName:
        (map['suppliers'] as Map<String, dynamic>?)?['supplier_name'] ??
        'Supplier',
    amount: (map['amount'] as num).toDouble(),
    method: map['payment_method'] as String,
    date: map['payment_date'] as String,
    status: map['status'] as String,
    reference: map['reference_number'] as String?,
  );
}

class Customer {
  const Customer({
    required this.id,
    required this.name,
    this.phone,
    this.email,
    this.address,
    this.notes,
  });

  final String id;
  final String name;
  final String? phone;
  final String? email;
  final String? address;
  final String? notes;

  factory Customer.fromMap(Map<String, dynamic> map) => Customer(
    id: map['id'] as String,
    name: map['customer_name'] as String,
    phone: map['phone'] as String?,
    email: map['email'] as String?,
    address: map['address'] as String?,
    notes: map['notes'] as String?,
  );
}

class CustomerInvoice {
  const CustomerInvoice({
    required this.id,
    required this.customerId,
    required this.customerName,
    required this.number,
    required this.date,
    required this.dueDate,
    required this.total,
    required this.paid,
    required this.outstanding,
    required this.status,
  });

  final String id;
  final String customerId;
  final String customerName;
  final String number;
  final String date;
  final String dueDate;
  final double total;
  final double paid;
  final double outstanding;
  final String status;

  factory CustomerInvoice.fromMap(Map<String, dynamic> map) => CustomerInvoice(
    id: map['id'] as String,
    customerId: map['customer_id'] as String,
    customerName:
        (map['customers'] as Map<String, dynamic>?)?['customer_name'] ??
        'Customer',
    number: map['invoice_number'] as String,
    date: map['invoice_date'] as String,
    dueDate: map['due_date'] as String,
    total: (map['total_amount'] as num).toDouble(),
    paid: (map['paid_amount'] as num).toDouble(),
    outstanding:
        ((map['total_amount'] as num) - (map['paid_amount'] as num)).toDouble(),
    status: map['status'] as String,
  );
}

class DashboardSummary {
  const DashboardSummary({
    required this.supplierOutstanding,
    required this.customerOutstanding,
    required this.totalPurchases,
    required this.supplierPayments,
    required this.customerInvoices,
    required this.customerPaid,
  });

  final double supplierOutstanding;
  final double customerOutstanding;
  final double totalPurchases;
  final double supplierPayments;
  final double customerInvoices;
  final double customerPaid;

  factory DashboardSummary.fromMap(
    Map<String, dynamic> map,
  ) => DashboardSummary(
    supplierOutstanding: (map['total_supplier_outstanding'] as num).toDouble(),
    customerOutstanding: (map['total_customer_outstanding'] as num).toDouble(),
    totalPurchases: (map['total_purchases'] as num).toDouble(),
    supplierPayments: (map['total_supplier_payments'] as num).toDouble(),
    customerInvoices: (map['total_customer_invoices'] as num).toDouble(),
    customerPaid: (map['total_customer_paid'] as num).toDouble(),
  );
}

class MonthlyPoint {
  const MonthlyPoint(this.label, this.value);

  final String label;
  final double value;
}

class PurchaseItemDraft {
  PurchaseItemDraft({
    required this.name,
    required this.quantity,
    required this.price,
  });

  String name;
  double quantity;
  double price;

  double get total => quantity * price;
}

class AllocationDraft {
  AllocationDraft({required this.purchaseId, required this.amount});

  String purchaseId;
  double amount;
}
