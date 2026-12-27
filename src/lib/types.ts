export type Role = 'owner' | 'admin' | 'staff' | 'viewer';
export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';
export type PaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'card' | 'other';
/** How a customer payment was made. 'return_credit' is made by a return (migration 013), never typed in. */
export type InvoicePaymentMethod = PaymentMethod | 'return_credit';

export interface Business { id: string; business_name: string; owner_id: string; currency_code: string; phone: string | null; address: string | null }
export interface Membership { id: string; business_id: string; user_id: string; role: Role; status: 'active' | 'removed'; businesses: Business }
export interface Member { id: string; user_id: string; role: Role; status: string; profiles: { full_name: string; email: string } | null }
export interface Invitation { id: string; business_id: string; email: string; role: Exclude<Role, 'owner'>; status: string; expires_at: string; businesses?: { business_name: string } | null }
export interface Shop { id: string; business_id: string; shop_name: string; phone: string | null; address: string | null; notes: string | null; is_active: boolean }
export interface ShopBalance { shop_id: string; shop_name: string; phone: string | null; is_active: boolean; total_purchased: number; total_allocated: number; total_paid: number; outstanding: number; unallocated_credit: number }
export interface Customer { id: string; business_id: string; customer_name: string; phone: string | null; email: string | null; address: string | null; notes: string | null }
export interface Product { id: string; business_id: string; product_name: string; unit: string | null; cost_price: number | null; selling_price: number | null; is_active: boolean; created_at: string;
  /** Added by migration 012. Missing before it has been run. */
  barcode?: string | null; alt_barcodes?: string[]; warranty_months?: number | null; track_serials?: boolean }
export interface PurchaseBalance { purchase_id: string; business_id: string; shop_id: string; invoice_number: string; purchase_date: string; due_date: string | null; created_at: string; total_amount: number; paid_amount: number; outstanding: number }
export interface PurchaseItem { id: string; product_name: string; quantity: number; unit_price: number; line_total: number }
export interface Payment { id: string; shop_id: string; amount: number; payment_method: PaymentMethod; payment_date: string; reference_number: string | null; notes: string | null; status: 'active' | 'reversed'; reversal_reason: string | null; shops?: { shop_name: string } | null }
export interface Allocation { id: string; payment_id: string; purchase_id: string; allocated_amount: number; allocation_type: 'auto' | 'manual'; created_at: string; purchases?: { invoice_number: string } | null }
export interface Quotation { id: string; business_id: string; customer_id: string; quotation_number: string; quotation_date: string; valid_until: string; subtotal: number; discount_amount: number; total_amount: number; status: QuotationStatus; terms_conditions: string | null; notes: string | null; customers?: { customer_name: string; phone: string | null; email: string | null; address: string | null } | null }
export interface QuotationItem { id: string; product_name: string; description: string | null; quantity: number; unit_price: number; discount_amount: number; line_total: number }
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'cancelled';
/** Invoice for a customer. Supplier invoices are purchases. */
export interface Invoice { id: string; business_id: string; customer_id: string; quotation_id: string | null; invoice_number: string; invoice_date: string; due_date: string; subtotal: number; discount_amount: number; total_amount: number; paid_amount: number; status: InvoiceStatus; paid_on: string | null; terms_conditions: string | null; notes: string | null; customers?: Quotation['customers'] }
/** Money received from a customer for one invoice. */
export interface InvoicePayment { id: string; invoice_id: string; amount: number; payment_method: InvoicePaymentMethod; return_id?: string | null; paid_on: string; reference_number: string | null; status: 'active' | 'reversed'; reversal_reason: string | null; created_at: string }
/** One physical unit with its serial number, from the serial_details view (migration 012). */
export interface SerialDetail {
  id: string; business_id: string; product_id: string; serial: string; product_name: string; warranty: number | null;
  purchase_id: string | null; purchase_number: string | null; purchase_date: string | null; shop_name: string | null;
  invoice_id: string | null; invoice_number: string | null; invoice_date: string | null; invoice_status: string | null; customer_id: string | null;
  order_id: string | null; channel: string | null; order_number: string | null; order_date: string | null; order_status: string | null;
  customer_name: string | null; customer_phone: string | null; sold_on: string | null; warranty_until: string | null;
  state: 'sold' | 'reserved' | 'in_stock' | 'unknown' | 'faulty'; created_at: string;
  /** Migration 013. Missing before it has been run. */
  return_id?: string | null; return_number?: string | null; returned_on?: string | null; faulty?: boolean;
  replaced_by?: string | null; replaced_by_serial?: string | null; replaces_id?: string | null; replaces_serial?: string | null;
  open_claim_id?: string | null; open_claim_number?: string | null;
}
export interface AppNotification { id: string; title: string; message: string; notification_type: string; is_read: boolean; created_at: string }

export const canWrite = (r?: Role) => r === 'owner' || r === 'admin' || r === 'staff';
export const canManage = (r?: Role) => r === 'owner' || r === 'admin';

export const statusTone = (s: QuotationStatus) =>
  ({ draft: 'muted', sent: 'info', accepted: 'ok', rejected: 'danger', expired: 'warn' } as const)[s];
