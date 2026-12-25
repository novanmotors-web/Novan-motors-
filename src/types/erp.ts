export type LanguageCode = 'en' | 'bn';

export type RecordStatus = 'active' | 'inactive';

export type ModuleKey =
  | 'dashboard'
  | 'company'
  | 'branches'
  | 'warehouses'
  | 'users'
  | 'roles'
  | 'products'
  | 'customers'
  | 'dealers'
  | 'suppliers'
  | 'employees'
  | 'purchase'
  | 'grn'
  | 'inventory'
  | 'transfers'
  | 'manufacturing'
  | 'bom'
  | 'qc'
  | 'sales'
  | 'invoices'
  | 'accounts'
  | 'dispatch'
  | 'gate_pass'
  | 'smart_card'
  | 'service'
  | 'warranty'
  | 'spare_parts'
  | 'imports'
  | 'transport'
  | 'expenses'
  | 'reports'
  | 'audit_logs'
  | 'settings'
  | 'vl_models'
  | 'colours'
  | 'batteries'
  | 'chargers'
  | 'dealer_ledger'
  | 'customer_ledger'
  | 'vendor_ledger'
  | 'payment_requests'
  | 'expense_categories'
  | 'telecalling';

export type PermissionAction =
  | 'view'
  | 'add'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'print'
  | 'export'
  | 'cancel'
  | 'post';

export type ModulePermissionSet = Record<PermissionAction, boolean>;

export type RolePermissionsMap = Record<ModuleKey, ModulePermissionSet>;

export interface Company {
  id: string;
  name: string;
  legalName: string;
  businessType: string;
  country: string;
  currency: string;
  logoUrl: string;
  logoWidth: number;
  logoHeight: number;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  website: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  invoiceTerms: string;
  invoicePrefix: string;
  allowNegativeStock: boolean;
  defaultLanguage: LanguageCode;
  // Invoice Format & Colour Settings (optional for backwards compatibility)
  invoiceTemplate?: 'classic_maroon' | 'modern_gold' | 'minimal_slate' | 'compact_gst';
  invoiceAccentColor?: string;
  invoiceHeaderBg?: string;
  invoiceShowBank?: boolean;
  invoiceShowStamp?: boolean;
  invoiceShowSerials?: boolean;
  invoiceFooterNote?: string;
  invoicePaperSize?: 'A4' | 'A4_LANDSCAPE' | 'THERMAL_80';
  // Costing, Profit Margin & Approval Threshold Settings
  defaultOverheadPercent?: number;
  defaultLaborCostPerUnit?: number;
  defaultTransportCostPerUnit?: number;
  defaultWarrantyReservePercent?: number;
  defaultDealerMarginPercent?: number;
  defaultTargetProfitPercent?: number;
  maxAutoDiscountPercent?: number;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type InvoiceFontFamily = 'Inter' | 'Roboto' | 'Poppins' | 'Public Sans';
export type InvoiceHeaderLayout = 'standard' | 'centered' | 'compact';
export type InvoiceFooterLayout = 'standard' | 'minimal' | 'detailed';

export interface InvoiceSettings {
  id: string;
  companyId: string;
  /** Empty string means company-wide default across all branches */
  branchId: string;
  scopeLabel: string;
  // Theme & Colors
  primaryColor: string;
  secondaryColor: string;
  accentColor?: string;
  borderColor: string;
  textColor: string;
  mutedTextColor: string;
  fontFamily: InvoiceFontFamily;
  fontSizeScale: number;
  // Layout, Media & Numbering
  headerLayout?: InvoiceHeaderLayout;
  footerLayout?: InvoiceFooterLayout;
  defaultPaperOrientation?: 'portrait' | 'landscape';
  logoUrlOverride?: string;
  stampImageUrl?: string;
  signatureImageUrl?: string;
  invoicePrefixOverride?: string;
  docNumberFormat?: string;
  // Editable Labels & Static Texts
  invoiceTitle: string;
  copyLabel: string;
  brandSubtitle: string;
  companyDetailsHeading: string;
  companyNameOverride: string;
  companyAddressOverride: string;
  companyStateOverride: string;
  companyGstinOverride: string;
  companyPanOverride: string;
  companyCin: string;
  companyTradeLicense: string;
  companyTimings: string;
  companyPhoneOverride: string;
  companyEmailOverride: string;
  companyWebsiteOverride: string;
  companyTagline: string;
  billedToHeading: string;
  shippedToHeading: string;
  placeOfSupplyLabel: string;
  supplyTypeLabel: string;
  invoiceStatusLabel: string;
  branchLabel: string;
  warehouseLabel: string;
  serialsLabel: string;
  hsnTableHeading: string;
  amountInWordsHeading: string;
  bankDetailsHeading: string;
  bankNameOverride: string;
  bankAccountOverride: string;
  bankIfscOverride: string;
  bankBranchOverride: string;
  termsHeading: string;
  defaultTermsText: string;
  customerSignatureLabel: string;
  signatoryText: string;
  stampTopText: string;
  stampCenterText: string;
  stampBottomText: string;
  footerNote: string;
  // Show / Hide Section Toggles
  showCompanyDetailsBox: boolean;
  showCompanyDetailsAllDocs?: boolean;
  showSupplySerialsGrid: boolean;
  showHsnSummaryTable: boolean;
  showAmountInWordsBox: boolean;
  showBankDetailsBox: boolean;
  showBankAllDocs?: boolean;
  showTermsBox: boolean;
  showCompanyStamp: boolean;
  showCustomerSignature: boolean;
  showSectionIcons: boolean;
  showDocStatusBadge?: boolean;
  showDateAndFy?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface Branch {
  id: string;
  companyId: string;
  code: string;
  name: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  contactPhone: string;
  contactEmail: string;
  managerName: string;
  isHeadOffice: boolean;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type WarehouseType =
  | 'Raw Material'
  | 'Spare Parts'
  | 'Battery'
  | 'Finished Goods'
  | 'Transit'
  | 'Service'
  | 'Rejected Goods'
  | 'General';

export interface Warehouse {
  id: string;
  companyId: string;
  branchId: string;
  code: string;
  name: string;
  warehouseType?: WarehouseType;
  address: string;
  managerName: string;
  managerPhone: string;
  capacity: number;
  capacityUnit: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface Role {
  id: string;
  companyId: string;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  isAdminRole: boolean;
  permissions: RolePermissionsMap;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface UserProfile {
  id: string;
  uid: string;
  companyId: string;
  inviteId?: string;
  displayName: string;
  email: string;
  phone: string;
  designation: string;
  loginUserId?: string;
  employeeId?: string;
  department?: string;
  isAdmin: boolean;
  roleIds: string[];
  branchIds: string[];
  warehouseIds: string[];
  modulePermissions: RolePermissionsMap;
  preferredLanguage: LanguageCode;
  status: 'active' | 'disabled';
  isSuperAdmin?: boolean;
  isLocked?: boolean;
  lockedReason?: string;
  lockedAt?: unknown;
  passwordResetRequestedAt?: unknown;
  isDeleted?: boolean;
  deletedAt?: unknown;
  lastLoginAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface UserInvite {
  id: string;
  companyId: string;
  email: string;
  displayName: string;
  phone: string;
  designation: string;
  isAdmin: boolean;
  roleIds: string[];
  branchIds: string[];
  warehouseIds: string[];
  modulePermissions: RolePermissionsMap;
  status: 'pending' | 'accepted' | 'revoked';
  acceptedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export const PRODUCT_TYPES = [
  'Finished Vehicle',
  'Spare Parts',
  'Raw Materials',
  'Battery',
  'Charger',
  'Motor',
  'Controller',
  'Chassis',
  'Accessories',
  'Consumables',
] as const;

export type ProductType = (typeof PRODUCT_TYPES)[number];

export interface Product {
  id: string;
  companyId: string;
  productCode: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  model: string;
  colour: string;
  unit: string;
  hsnCode: string;
  gstRate: number;
  purchasePrice: number;
  salesPrice: number;
  minimumStock: number;
  maximumStock?: number;
  productType: ProductType;
  serialNumberRequired: boolean;
  warrantyApplicable?: boolean;
  warrantyMonths?: number;
  barcode: string;
  defaultWarehouseId: string;
  description: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface AuditLog {
  id: string;
  companyId: string;
  branchId?: string;
  warehouseId?: string;
  userId: string;
  userEmail: string;
  userName: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  changes?: Record<string, unknown>;
  status: 'success' | 'denied' | 'failed';
  createdAt?: unknown;
}

// ---------------------------------------------------------------------------
// Phase 2+: Parties, HR, Logistics & Configurable Catalog
// ---------------------------------------------------------------------------
export type CustomerType = 'Retail' | 'Business' | 'Dealer';

export interface Customer {
  id: string;
  companyId: string;
  code: string;
  name: string;
  customerType?: CustomerType;
  phone: string;
  alternatePhone?: string;
  email: string;
  gstin: string;
  pan?: string;
  billingAddress: string;
  shippingAddress: string;
  district?: string;
  state: string;
  pincode: string;
  branchId?: string;
  paymentTerms?: string;
  creditLimit: number;
  openingBalance: number;
  currentBalance: number;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface Dealer {
  id: string;
  companyId: string;
  code: string;
  name: string;
  ownerName?: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  pan?: string;
  address: string;
  district?: string;
  state: string;
  pincode: string;
  branchId?: string;
  paymentTerms?: string;
  creditLimit: number;
  openingBalance: number;
  outstandingAmount: number;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface Supplier {
  id: string;
  companyId: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  address: string;
  district?: string;
  state: string;
  pincode?: string;
  branchId?: string;
  creditLimit?: number;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  paymentTerms: string;
  openingBalance: number;
  payableAmount: number;
  isImportSupplier: boolean;
  country: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface Employee {
  id: string;
  companyId: string;
  branchId: string;
  code: string;
  name: string;
  department: string;
  designation: string;
  phone: string;
  email: string;
  joiningDate: string;
  basicSalary: number;
  hra: number;
  allowances: number;
  linkedUserUid: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface AttendanceRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  date: string;
  attendanceStatus: 'Present' | 'Absent' | 'Half Day' | 'Leave';
  shift: string;
  remarks: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface PayrollRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  month: string;
  daysWorked: number;
  grossSalary: number;
  deductions: number;
  netSalary: number;
  paymentStatus: 'Pending' | 'Paid';
  createdAt?: unknown;
  createdBy: string;
}

export interface Transporter {
  id: string;
  companyId: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  gstin: string;
  vehicleNumbers: string;
  driverName: string;
  driverPhone: string;
  driverLicense: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface CatalogConfig {
  id: string;
  companyId: string;
  categories: string[];
  models: string[];
  colours: string[];
  units: string[];
  expenseCategories: string[];
  warrantyRules: {
    vehicleMonths: number;
    batteryMonths: number;
    motorMonths: number;
    controllerMonths: number;
    chargerMonths: number;
  };
  updatedAt?: unknown;
  updatedBy: string;
}

// ---------------------------------------------------------------------------
// Phase 3: Purchase, GRN, Inventory, Stock Transfer & Imports
// ---------------------------------------------------------------------------
export interface PurchaseOrderItem {
  productId: string;
  productCode: string;
  productName: string;
  hsnCode: string;
  quantity: number;
  receivedQuantity: number;
  unitRate: number;
  discountPercent: number;
  gstRate: number;
  taxableValue: number;
  gstAmount: number;
  totalAmount: number;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Submitted'
  | 'Approved'
  | 'Ordered'
  | 'Partially Received'
  | 'Fully Received'
  | 'Closed'
  | 'Rejected'
  | 'Cancelled';

export interface PurchaseOrder {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  poNumber: string;
  poDate: string;
  expectedDeliveryDate: string;
  supplierId: string;
  supplierName: string;
  supplierState: string;
  paymentTerms: string;
  remarks: string;
  items: PurchaseOrderItem[];
  subtotal: number;
  totalGst: number;
  grandTotal: number;
  status: PurchaseOrderStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  approvalRemarks?: string;
  approvalHistory?: ApprovalHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface GrnItem {
  productId: string;
  productCode: string;
  productName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  shortageQuantity: number;
  damageQuantity: number;
  unitRate: number;
  batchNumber: string;
  serialNumbers: string[];
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
}

export interface GrnRecord {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  grnNumber: string;
  poId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  receivedDate: string;
  items: GrnItem[];
  remarks: string;
  status: 'Draft' | 'Submitted' | 'Approved' | 'POSTED' | 'Rejected';
  submittedBy?: string;
  submittedAt?: unknown;
  approvedBy?: string;
  approvedAt?: unknown;
  postedBy?: string;
  postedAt?: unknown;
  rejectedBy?: string;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface StockBalance {
  id: string; // `${warehouseId}__${productId}` (single shared inventory record)
  companyId: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productCode: string;
  productName: string;
  productType: string;
  model: string;
  colour: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
  sellingPrice?: number;
  availableQty: number;
  reservedQty: number;
  inTransitQty: number;
  damagedQty: number;
  rejectedQty: number;
  averageCost: number;
  updatedAt?: unknown;
}

export interface StockMovement {
  id: string;
  companyId: string;
  transactionType:
    | 'OPENING'
    | 'GRN_INWARD'
    | 'TRANSFER_OUT'
    | 'TRANSFER_IN'
    | 'PRODUCTION_ISSUE'
    | 'PRODUCTION_FG'
    | 'SALES_OUTWARD'
    | 'SALES_RETURN'
    | 'SERVICE_ISSUE'
    | 'DISPATCH_RESERVE'
    | 'DISPATCH_RELEASE'
    | 'DISPATCH_ISSUE'
    | 'ADJUSTMENT';
  productId: string;
  productCode: string;
  productName: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
  quantity: number;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  remarks: string;
  approvalStatus: 'Approved' | 'Pending';
  transactionDate: string;
  createdBy: string;
  createdAt?: unknown;
}

export type StockTransferStatus =
  | 'Requested'
  | 'Approved'
  | 'Dispatched'
  | 'In Transit'
  | 'Received'
  | 'Completed';

export interface StockTransfer {
  id: string;
  companyId: string;
  transferNumber: string;
  transferDate: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  productId: string;
  productCode: string;
  productName: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomVersion?: string;
  quantity: number;
  remarks: string;
  status: StockTransferStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface ImportShipment {
  id: string;
  companyId: string;
  warehouseId: string;
  shipmentNumber: string;
  supplierId: string;
  supplierName: string;
  countryOfOrigin: string;
  currency: string;
  exchangeRate: number;
  proformaInvoiceNo: string;
  commercialInvoiceNo: string;
  packingListNo: string;
  billOfLadingNo: string;
  containerNumber: string;
  shippingLine: string;
  portOfLoading: string;
  portOfDischarge: string;
  etaDate: string;
  actualArrivalDate: string;
  billOfEntryNo: string;
  allocationBasis: 'quantity' | 'value';
  freightCostInr: number;
  insuranceCostInr: number;
  customsDutyInr: number;
  portClearingInr: number;
  items: {
    productId: string;
    productName: string;
    quantity: number;
    foreignUnitPrice: number;
    baseInrValue: number;
    allocatedChargesInr: number;
    landedUnitCostInr: number;
  }[];
  totalLandedCostInr: number;
  status: 'In Transit' | 'Customs' | 'Cleared' | 'Received';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

// ---------------------------------------------------------------------------
// Phase 4: Manufacturing, BOM, Traceability & Quality Control
// ---------------------------------------------------------------------------
export type BomComponentCategory =
  | 'Battery'
  | 'Charger'
  | 'Motor'
  | 'Controller'
  | 'Other Components';

export type BomStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Obsolete';

export interface BomComponent {
  productId: string;
  productCode: string;
  componentName: string;
  category?: BomComponentCategory;
  sourceType?: 'product' | 'battery' | 'charger';
  sourceId?: string;
  batteryCode?: string;
  chargerCode?: string;
  requiredQty: number;
  unit: string;
  standardCost: number;
}

export interface BillOfMaterials {
  id: string;
  companyId: string;
  bomCode: string;
  bomNumber?: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  vehicleModel: string;
  finishedProductId: string;
  finishedProductName: string;
  revision: string;
  versionNumber?: number;
  effectiveDate: string;
  revisionDate?: string;
  bomStatus?: BomStatus;
  parentBomId?: string;
  submittedBy?: string;
  submittedAt?: unknown;
  approvedBy?: string;
  approvedAt?: unknown;
  rejectedBy?: string;
  rejectionReason?: string;
  notes?: string;
  components: BomComponent[];
  totalStandardCost: number;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type ProductionStatus =
  | 'Planned'
  | 'Approved'
  | 'Materials Reserved'
  | 'Materials Issued'
  | 'Assembling'
  | 'QC Pending'
  | 'QC Approved'
  | 'Finished Goods Approved'
  | 'Rework'
  | 'Rejected';

export interface ProductionOrder {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  orderNumber: string;
  productionDate: string;
  bomId: string;
  vehicleModel: string;
  colour: string;
  finishedProductId: string;
  plannedQuantity: number;
  completedQuantity: number;
  assemblyOperator: string;
  totalMaterialCost: number;
  labourOverheadCost: number;
  unitProductionCost: number;
  status: ProductionStatus;
  remarks: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface VehicleSerial {
  id: string;
  companyId: string;
  warehouseId: string;
  productionOrderId: string;
  productId: string;
  vehicleModel: string;
  colour: string;
  vehicleNumber: string;
  chassisNumber: string;
  motorNumber: string;
  controllerNumber: string;
  batteryNumber: string;
  chargerNumber?: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryDetails: string;
  controllerDetails: string;
  productionDate: string;
  assemblyOperator: string;
  qualityInspector: string;
  qcStatus: 'Pending' | 'Passed' | 'Rework' | 'Rejected';
  lifecycleStatus: 'In Assembly' | 'Available' | 'Allocated' | 'Dispatched' | 'Delivered';
  readyStatus?: DispatchVehicleReadiness;
  dispatchId?: string;
  dispatchNumber?: string;
  dispatchDate?: string;
  storeVerified?: boolean;
  storeVerifiedBy?: string;
  storeVerifiedAt?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  dealerId?: string;
  dealerName?: string;
  customerId?: string;
  customerName?: string;
  saleDate?: string;
  remarks?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export type ComponentSerialType =
  | 'Chassis'
  | 'Motor'
  | 'Controller'
  | 'Battery'
  | 'Charger';

export type ComponentSerialStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'ISSUED'
  | 'DAMAGED'
  | 'RETURNED';

export interface ComponentSerial {
  id: string;
  companyId: string;
  warehouseId: string;
  warehouseName?: string;
  productId: string;
  productCode: string;
  productName: string;
  componentType: ComponentSerialType;
  serialNumber: string;
  status: ComponentSerialStatus;
  allocatedDispatchId?: string;
  allocatedDispatchNumber?: string;
  allocatedChassisNumber?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  grnNumber?: string;
  remarks?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type SerialHistoryAction =
  | 'REGISTERED'
  | 'UPDATED'
  | 'RESERVED'
  | 'RELEASED'
  | 'VERIFIED'
  | 'ISSUED'
  | 'READY_FOR_BILLING'
  | 'INVOICED'
  | 'DISPATCHED'
  | 'DELIVERED'
  | 'ADMIN_OVERRIDE';

export interface SerialHistoryEntry {
  id: string;
  companyId: string;
  warehouseId?: string;
  componentType: ComponentSerialType | 'Vehicle';
  serialNumber: string;
  chassisNumber?: string;
  action: SerialHistoryAction;
  previousStatus?: string;
  nextStatus?: string;
  referenceType: 'DispatchChallan' | 'SalesInvoice' | 'ComponentSerial' | 'VehicleSerial';
  referenceId: string;
  referenceNumber: string;
  remarks: string;
  isAdminOverride?: boolean;
  overrideReason?: string;
  actorName: string;
  createdBy: string;
  createdAt?: unknown;
}

export type DispatchVehicleReadiness =
  | 'PENDING COMPONENT DETAILS'
  | 'READY FOR BILLING'
  | 'INVOICED';

export type DispatchReadinessStatus =
  | 'PENDING COMPONENT DETAILS'
  | 'READY FOR BILLING'
  | 'PARTIALLY INVOICED'
  | 'INVOICED';

export interface InvoiceVehicleSerialDetail {
  vehicleSerialId?: string;
  productId?: string;
  vehicleModel: string;
  colour: string;
  chassisNumber: string;
  motorNumber: string;
  controllerNumber: string;
  batteryNumber: string;
  chargerNumber: string;
}

export interface DispatchVehicleLine {
  lineId: string;
  vehicleSerialId?: string;
  productId?: string;
  productCode?: string;
  productName?: string;
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  chassisNumber: string;
  motorNumber: string;
  controllerNumber: string;
  batteryNumber: string;
  chargerNumber: string;
  quantity: number;
  verifiedByStore?: boolean;
  verifiedByName?: string;
  verifiedAt?: string;
  verificationRemarks?: string;
  readyStatus: DispatchVehicleReadiness;
  missingFields?: string[];
  invoiceId?: string;
  invoiceNumber?: string;
  remarks?: string;
}

export interface QualityCheck {
  id: string;
  companyId: string;
  inspectionNumber: string;
  productionOrderId: string;
  vehicleSerialId: string;
  vehicleNumber: string;
  chassisNumber: string;
  vehicleModel: string;
  stage:
    | 'Incoming Material'
    | 'Assembly Inspection'
    | 'Electrical Inspection'
    | 'Mechanical Inspection'
    | 'Road Test'
    | 'Final Inspection';
  inspector: string;
  inspectionDate: string;
  checklistResults: { item: string; passed: boolean }[];
  testResult: 'Passed' | 'Rework' | 'Rejected';
  defects: string;
  correctiveAction: string;
  remarks: string;
  createdAt?: unknown;
  createdBy: string;
}

// ---------------------------------------------------------------------------
// Phase 5: Sales, GST Invoice, Accounting & Expenses
// ---------------------------------------------------------------------------
export interface InvoiceItem {
  productId: string;
  productCode: string;
  productName: string;
  hsnCode: string;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent: number;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  vehicleSerialIds?: string[];
  vlModelId?: string;
  vlModelCode?: string;
  vlModelName?: string;
  colourId?: string;
  colourCode?: string;
  colourName?: string;
  batteryId?: string;
  batteryCode?: string;
  batteryName?: string;
  chargerId?: string;
  chargerCode?: string;
  chargerName?: string;
  bomId?: string;
  bomVersion?: string;
}

export interface SalesOrder {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  orderNumber: string;
  orderDate: string;
  deliveryDate: string;
  partyType: 'Customer' | 'Dealer';
  partyId: string;
  partyName: string;
  partyState: string;
  partyGstin: string;
  items: InvoiceItem[];
  subtotal: number;
  totalTax: number;
  grandTotal: number;
  status:
    | 'Enquiry'
    | 'Quotation'
    | 'Pending Discount Approval'
    | 'Discount Rejected'
    | 'Confirmed'
    | 'Invoiced'
    | 'Cancelled';
  maxDiscountPercent?: number;
  discountApprovalStatus?: 'Not Required' | 'Pending' | 'Approved' | 'Rejected';
  discountApprovedBy?: string;
  discountApprovedAt?: string;
  discountApprovalRemarks?: string;
  approvalHistory?: ApprovalHistoryEntry[];
  sourceLeadId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface SalesInvoice {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceType: 'Tax Invoice' | 'B2B' | 'B2C' | 'Proforma' | 'Credit Note' | 'Debit Note';
  salesOrderId?: string;
  partyType: 'Customer' | 'Dealer';
  partyId: string;
  partyName: string;
  partyGstin: string;
  billingAddress: string;
  shippingAddress: string;
  placeOfSupply: string;
  isInterState: boolean;
  items: InvoiceItem[];
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  amountInWords: string;
  allocatedSerialIds: string[];
  dispatchId?: string;
  dispatchNumber?: string;
  vehicleSerialDetails?: InvoiceVehicleSerialDetail[];
  status: 'Draft' | 'Posted' | 'Paid' | 'Partially Paid' | 'Returned';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface AccountHead {
  id: string;
  companyId: string;
  code: string;
  name: string;
  accountType: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  openingBalance: number;
  status: RecordStatus;
  createdAt?: unknown;
  createdBy: string;
}

export interface JournalEntryLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  narration?: string;
}

export interface JournalEntry {
  id: string;
  companyId: string;
  voucherNumber: string;
  voucherType: 'Journal' | 'Sales' | 'Purchase' | 'Payment' | 'Receipt' | 'Contra' | 'Expense' | 'Reversal';
  entryDate: string;
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  narration: string;
  lines: JournalEntryLine[];
  totalDebit: number;
  totalCredit: number;
  reversedEntryId?: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface ExpenseRecord {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  voucherNumber: string;
  expenseDate: string;
  category: string;
  description: string;
  amount: number;
  gstAmount: number;
  totalAmount: number;
  paymentMode: 'Cash' | 'Bank' | 'UPI';
  status: 'Pending' | 'Approved' | 'Rejected';
  approvedBy?: string;
  createdAt?: unknown;
  createdBy: string;
}

// ---------------------------------------------------------------------------
// Phase 6 & 7: Dispatch, Gate Pass, Smart Card, Service & Warranty
// ---------------------------------------------------------------------------
export interface DispatchRecord {
  id: string;
  companyId: string;
  warehouseId: string;
  dispatchNumber: string;
  dispatchDate: string;
  invoiceId: string;
  invoiceNumber: string;
  linkedInvoiceIds?: string[];
  linkedInvoiceNumbers?: string[];
  partyType?: 'Dealer' | 'Customer';
  dealerId: string;
  dealerName: string;
  customerId?: string;
  customerName?: string;
  transporterId: string;
  transporterName: string;
  truckNumber: string;
  driverName: string;
  lrNumber: string;
  vehicleSerialIds: string[];
  chassisNumbers: string[];
  motorNumbers?: string[];
  controllerNumbers?: string[];
  batteryNumbers?: string[];
  chargerNumbers?: string[];
  vehicles?: DispatchVehicleLine[];
  quantity: number;
  remarks: string;
  readinessStatus?: DispatchReadinessStatus;
  challanCompleted?: boolean;
  storeVerified?: boolean;
  storeVerifiedBy?: string;
  storeVerifiedByUid?: string;
  storeVerifiedAt?: string;
  storeNotes?: string;
  completedAt?: string;
  adminOverride?: boolean;
  adminOverrideReason?: string;
  adminOverrideBy?: string;
  adminOverrideAt?: string;
  status:
    | 'Planned'
    | 'Pending Component Details'
    | 'Pending Store Verification'
    | 'Ready for Billing'
    | 'Approved'
    | 'In Transit'
    | 'Delivered'
    | 'Completed';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type GatePassType =
  | 'Sales Dispatch'
  | 'Material Inward'
  | 'Material Outward'
  | 'Returnable'
  | 'Non-Returnable'
  | 'Vehicle Movement'
  | 'Service Movement'
  | 'Internal Transfer';

export interface GatePass {
  id: string;
  companyId: string;
  warehouseId: string;
  gatePassNumber: string;
  gatePassDate: string;
  gatePassType: GatePassType;
  partyName: string;
  address: string;
  vehicleNumber: string;
  driverName: string;
  materialDetails: string;
  quantity: number;
  chassisNumber: string;
  referenceInvoice: string;
  referenceDispatch: string;
  purpose: string;
  authorizedBy: string;
  securityVerified: boolean;
  securityVerifiedBy: string;
  expectedReturnDate: string;
  actualReturnDate: string;
  remarks: string;
  status: 'Issued' | 'Verified' | 'Returned' | 'Closed';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface SmartCardRecord {
  id: string;
  companyId: string;
  cardNumber: string;
  vehicleSerialId: string;
  vehicleNumber: string;
  chassisNumber: string;
  motorNumber: string;
  controllerDetails: string;
  batteryDetails: string;
  vehicleModel: string;
  colour: string;
  dealerName: string;
  customerName: string;
  invoiceNumber: string;
  saleDate: string;
  warrantyStartDate: string;
  warrantyEndDate: string;
  reprintCount: number;
  lastPrintedAt?: unknown;
  createdAt?: unknown;
  createdBy: string;
}

export type ServiceJobStatus =
  | 'Pending'
  | 'Assigned'
  | 'In Progress'
  | 'Waiting for Parts'
  | 'Completed'
  | 'Delivered';

export interface ServiceJob {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  jobCardNumber: string;
  serviceDate: string;
  vehicleSerialId: string;
  vehicleNumber: string;
  chassisNumber: string;
  motorNumber: string;
  vehicleModel: string;
  customerName: string;
  customerPhone: string;
  dealerName: string;
  complaint: string;
  technicianName: string;
  sparePartsIssued: {
    productId: string;
    productName: string;
    quantity: number;
    rate: number;
    total: number;
  }[];
  labourCharges: number;
  partsTotal: number;
  grandTotal: number;
  feedback: string;
  status: ServiceJobStatus;
  billApprovalStatus?: 'Not Required' | 'Pending' | 'Approved' | 'Rejected';
  billApprovedBy?: string;
  billApprovedAt?: string;
  billApprovalRemarks?: string;
  approvalHistory?: ApprovalHistoryEntry[];
  serviceCallId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface WarrantyRecord {
  id: string;
  companyId: string;
  registrationNumber: string;
  vehicleSerialId: string;
  vehicleNumber: string;
  chassisNumber: string;
  componentType: 'Complete Vehicle' | 'Battery' | 'Motor' | 'Controller' | 'Charger' | 'Other';
  componentSerialNumber: string;
  customerName: string;
  dealerName: string;
  invoiceNumber: string;
  invoiceDate: string;
  startDate: string;
  durationMonths: number;
  expiryDate: string;
  claims: {
    claimId: string;
    claimDate: string;
    issue: string;
    status: 'Pending' | 'Approved' | 'Rejected' | 'Replaced';
    replacementSerial: string;
  }[];
  status: 'Active' | 'Expired' | 'Claimed';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

// ---------------------------------------------------------------------------
// Phase 8: Vehicle Model / Colour / Battery / Charger Masters & Party Ledgers
// ---------------------------------------------------------------------------
export interface ColourOption {
  id: string;
  companyId: string;
  colourCode: string;
  colourName: string;
  hexCode: string;
  description: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type BatteryChemistry = 'Lead Acid' | 'Lithium' | 'Other';

export interface BatteryMaster {
  id: string;
  companyId: string;
  batteryCode: string;
  batteryName: string;
  brand: string;
  batteryType: string;
  voltage: string;
  capacityAh: number;
  chemistry: BatteryChemistry;
  quantityPerVehicle: number;
  warrantyMonths: number;
  hsnCode: string;
  gstRate: number;
  purchasePrice: number;
  sellingPrice: number;
  description: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface ChargerMaster {
  id: string;
  companyId: string;
  chargerCode: string;
  chargerName: string;
  brand: string;
  chargerType: string;
  inputVoltage: string;
  outputVoltage: string;
  outputCurrentAmp: number;
  connectorType: string;
  compatibleBatteryType: BatteryChemistry | 'Universal';
  warrantyMonths: number;
  hsnCode: string;
  gstRate: number;
  purchasePrice: number;
  sellingPrice: number;
  description: string;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface VehicleModelConfig {
  colourIds: string[];
  batteryIds: string[];
  chargerIds: string[];
  defaultColourId: string;
  defaultBatteryId: string;
  defaultChargerId: string;
  approvedBomId: string;
  approvedBomVersion?: string;
  warrantyPolicy: string;
  hsnCode: string;
  gstRate: number;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface VehicleModel {
  id: string;
  companyId: string;
  modelCode: string; // unique VL Model Code per company
  modelName: string; // unique VL Model Name per company
  category: string;
  vehicleType: string;
  brand: string;
  description: string;
  seatingOrLoadCapacity: string;
  motorWatt: number;
  motorType: string;
  controllerSpec: string;
  batteryConfigSpec: string;
  chargerSpec: string;
  warrantyPolicy: string;
  hsnCode: string;
  gstRate: number;
  standardPurchasePrice: number;
  standardSellingPrice: number;
  linkedProductId?: string;
  config: VehicleModelConfig;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type LedgerPartyType = 'Dealer' | 'Customer' | 'Vendor';

export type LedgerTxType =
  | 'OPENING'
  | 'SALES_INVOICE'
  | 'PROFORMA_REF'
  | 'PURCHASE_INVOICE'
  | 'GRN_REF'
  | 'PAYMENT_RECEIVED'
  | 'ADVANCE_PAYMENT'
  | 'PARTIAL_PAYMENT'
  | 'PAYMENT_VOUCHER'
  | 'CREDIT_NOTE'
  | 'DEBIT_NOTE'
  | 'SALES_RETURN'
  | 'PURCHASE_RETURN'
  | 'DISCOUNT_ADJUSTMENT'
  | 'REFUND';

export interface LedgerTransaction {
  id: string; // deterministic idempotency doc ID
  companyId: string;
  branchId?: string;
  partyType: LedgerPartyType;
  partyId: string;
  partyCode: string;
  partyName: string;
  txType: LedgerTxType;
  txDate: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  voucherId?: string;
  voucherNumber?: string;
  paymentMode?: 'Cash' | 'Bank' | 'UPI' | 'Cheque' | 'NEFT/RTGS' | 'Adjustment';
  debit: number;
  credit: number;
  notes: string;
  idempotencyKey: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface PurchaseInvoice {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  invoiceNumber: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  poId?: string;
  poNumber?: string;
  grnId?: string;
  grnNumber?: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierGstin: string;
  taxableTotal: number;
  gstTotal: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid';
  remarks: string;
  items: PurchaseOrderItem[];
  status: 'Posted';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

// ---------------------------------------------------------------------------
// Phase 9: Universal Department Payment Request & Purchase Payment Management
// ---------------------------------------------------------------------------
export const ERP_DEPARTMENTS = [
  'Purchase Department',
  'Sales Department',
  'Store Department',
  'Service Department',
  'Accounts Department',
  'HR Department',
  'Admin Department',
  'Transport / Logistics Department',
  'Factory / Production Department',
  'Marketing Department',
  'Telecalling Department',
  'Other Departments',
] as const;

export type ErpDepartment = (typeof ERP_DEPARTMENTS)[number];

export const PURCHASE_PAYMENT_TYPES = [
  'Supplier Advance Payment',
  'Purchase Order Payment',
  'GRN Based Payment',
  'Purchase Invoice Payment',
  'Partial Supplier Payment',
  'Full Supplier Payment',
  'Transport / Freight Payment',
  'Loading / Unloading Charges',
  'Purchase Return Adjustment',
  'Other Purchase Expenses',
] as const;

export type PurchasePaymentType = (typeof PURCHASE_PAYMENT_TYPES)[number];

export type PaymentRequestKind = 'PURCHASE' | 'EXPENSE';

export const PAYMENT_PAYEE_TYPES = [
  'Vendor',
  'Supplier',
  'Dealer',
  'Customer',
  'Employee',
  'Transporter',
  'Government Department',
  'Other',
] as const;

export type PaymentPayeeType = (typeof PAYMENT_PAYEE_TYPES)[number];

export const PAYMENT_PRIORITIES = ['Normal', 'Urgent', 'Critical'] as const;
export type PaymentPriority = (typeof PAYMENT_PRIORITIES)[number];

export const PAYMENT_EXECUTION_MODES = [
  'Cash',
  'Bank Transfer',
  'NEFT',
  'RTGS',
  'IMPS',
  'UPI',
  'Cheque',
] as const;

export type PaymentExecutionMode = (typeof PAYMENT_EXECUTION_MODES)[number];

export type PaymentRequestStatus =
  | 'Draft'
  | 'Submitted'
  | 'Department Verification'
  | 'Pending Admin Approval'
  | 'Approved'
  | 'Rejected'
  | 'Returned for Correction'
  | 'Sent to Accounts'
  | 'Payment Processing'
  | 'Partially Paid'
  | 'Paid'
  | 'Completed';

export interface PaymentAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  refUrl?: string; // external URL or small receipt reference (no credentials)
  uploadedAt: string;
  uploadedBy: string;
}

export interface PaymentRequestItem {
  id: string;
  category: string;
  subcategory: string;
  description: string;
  expenseDate: string;
  quantity: number;
  unitRate: number;
  taxableAmount: number;
  gstAmount: number;
  totalAmount: number;
  costCenter?: string;
}

export interface PaymentInvoiceRef {
  purchaseInvoiceId?: string;
  poId?: string;
  poNumber?: string;
  grnId?: string;
  grnNumber?: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  invoiceAmount: number;
  previousPaidAmount: number;
  outstandingAmount: number;
  requestedAmount: number;
  gstAmount: number;
}

export interface PaymentRequest {
  id: string;
  companyId: string;
  branchId: string;
  departmentId: string; // normalized slug of department
  departmentName: ErpDepartment;
  financialYearId: string;
  requestNumber: string;
  requestDate: string;
  requestKind: PaymentRequestKind;
  purchasePaymentType?: PurchasePaymentType;
  requesterName: string;
  requesterUid: string;
  category: string;
  subcategory: string;
  payeeType: PaymentPayeeType;
  payeeId?: string;
  payeeCode?: string;
  payeeName: string;
  relatedPartyType?: 'Dealer' | 'Customer' | 'Vendor' | 'Employee' | 'Transporter' | 'Other';
  relatedPartyId?: string;
  relatedPartyName?: string;
  relatedPoNumber?: string;
  relatedGrnNumber?: string;
  relatedInvoiceNumber?: string;
  relatedJobCardNumber?: string;
  description: string;
  expenseDate: string;
  requestedAmount: number;
  gstAmount: number;
  totalAmount: number;
  approvedAmount: number;
  paidAmount: number;
  remainingAmount: number;
  priority: PaymentPriority;
  preferredPaymentMethod: PaymentExecutionMode;
  requiredPaymentDate: string;
  preferredAccountId?: string;
  preferredAccountName?: string;
  reason: string;
  remarks: string;
  items: PaymentRequestItem[];
  invoiceRefs: PaymentInvoiceRef[];
  attachments: PaymentAttachmentMeta[];
  status: PaymentRequestStatus;
  approvalLevelRequired: number;
  currentApprovalLevel: number;
  deptVerifiedBy?: string;
  deptVerifiedByName?: string;
  deptVerifiedAt?: string;
  adminApprovedBy?: string;
  adminApprovedByName?: string;
  adminApprovedAt?: string;
  rejectedBy?: string;
  rejectedByName?: string;
  rejectionReason?: string;
  returnedReason?: string;
  advanceAuthorized?: boolean;
  lastPaymentDate?: string;
  lastVoucherNumber?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface PaymentRequestItemRecord extends PaymentRequestItem {
  requestId: string;
  requestNumber: string;
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  status: PaymentRequestStatus;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface PaymentApprovalRecord {
  id: string;
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  requestId: string;
  requestNumber: string;
  action: 'SUBMIT' | 'DEPT_VERIFY' | 'ADMIN_APPROVE' | 'REJECT' | 'RETURN' | 'SEND_TO_ACCOUNTS';
  level: number;
  previousStatus: PaymentRequestStatus;
  newStatus: PaymentRequestStatus;
  actorUid: string;
  actorName: string;
  actorRole: string;
  comment: string;
  approvedAmount?: number;
  status: PaymentRequestStatus;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface PaymentTransaction {
  id: string; // deterministic idempotency ID
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  requestId: string;
  requestNumber: string;
  voucherId: string;
  voucherNumber: string;
  paymentDate: string;
  payeeType: PaymentPayeeType;
  payeeId?: string;
  payeeName: string;
  amount: number;
  gstPortion: number;
  paymentMode: PaymentExecutionMode;
  accountId: string; // bank/cash COA account ID
  accountCode: string;
  accountName: string;
  utrOrReference: string;
  chequeNumber?: string;
  proofRef?: PaymentAttachmentMeta;
  remarks: string;
  journalEntryId: string;
  ledgerTransactionId?: string;
  idempotencyKey: string;
  status: 'Posted' | 'Failed';
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface PaymentVoucher {
  id: string;
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  voucherNumber: string;
  voucherDate: string;
  requestId: string;
  requestNumber: string;
  transactionId: string;
  payeeType: PaymentPayeeType;
  payeeName: string;
  departmentName: ErpDepartment;
  category: string;
  subcategory: string;
  amount: number;
  paymentMode: PaymentExecutionMode;
  bankOrCashAccount: string;
  utrOrReference: string;
  chequeNumber?: string;
  narration: string;
  preparedBy: string;
  approvedBy: string;
  status: 'Posted';
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface ExpenseCategoryConfig {
  id: string;
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  requestNumber: string; // category code
  name: string;
  subcategories: string[];
  defaultExpenseAccountCode: string;
  isSystemDefault: boolean;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface PaymentApprovalRule {
  id: string;
  companyId: string;
  branchId: string; // '' means all branches
  departmentId: string; // '' means all departments
  departmentName: string;
  financialYearId: string;
  requestNumber: string; // rule code
  minAmount: number;
  maxAmount: number; // 0 = unlimited
  levelsRequired: 1 | 2;
  deptApproverRoleIds: string[];
  adminApproverRoleIds: string[];
  allowEmergencyBypassDept: boolean;
  blockSelfApproval: boolean;
  status: RecordStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface ErpNotification {
  id: string;
  companyId: string;
  branchId: string;
  departmentId: string;
  financialYearId: string;
  requestNumber: string;
  title: string;
  message: string;
  eventType:
    | 'PR_SUBMITTED'
    | 'PR_DEPT_VERIFIED'
    | 'PR_APPROVED'
    | 'PR_REJECTED'
    | 'PR_RETURNED'
    | 'PR_PAID'
    | 'PR_PARTIALLY_PAID'
    | 'PR_PAYMENT_FAILED';
  targetRoles: string[]; // e.g., ['ADMIN', 'ACCOUNTS', 'MANAGEMENT', 'DEPT_HEAD']
  targetUserUid?: string;
  entityType: string;
  entityId: string;
  readByUids: string[];
  status: 'unread' | 'read';
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

// ---------------------------------------------------------------------------
// Existing System Integration Update Types
// ---------------------------------------------------------------------------
export interface ApprovalHistoryEntry {
  action: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'OVERRIDE';
  byUid: string;
  byName: string;
  remarks: string;
  timestamp: string;
}

export interface LoginUserMap {
  id: string; // normalized lowercase loginUserId
  companyId: string;
  loginUserId: string;
  email: string;
  uid: string;
  status: 'active' | 'disabled';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface CostingSheet {
  id: string;
  companyId: string;
  sheetNumber: string;
  costingDate: string;
  vlModelId: string;
  vlModelCode: string;
  vlModelName: string;
  bomId: string;
  bomVersion: string;
  bomMaterialCost: number;
  overheadPercent: number;
  overheadAmount: number;
  laborCostPerUnit: number;
  transportCostPerUnit: number;
  warrantyReservePercent: number;
  warrantyReserveAmount: number;
  totalFactoryCost: number;
  dealerMarginPercent: number;
  dealerMarginAmount: number;
  targetProfitPercent: number;
  targetProfitAmount: number;
  exShowroomBasePrice: number;
  gstPercent: number;
  gstAmount: number;
  finalSellingPrice: number;
  netProfitMarginPercent: number;
  remarks: string;
  status: 'Draft' | 'Active' | 'Archived';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type TelecallingLeadStatus =
  | 'New'
  | 'Called'
  | 'Interested'
  | 'Follow-Up'
  | 'Converted'
  | 'Not Interested';

export interface TelecallingLead {
  id: string;
  companyId: string;
  branchId: string;
  leadNumber: string;
  leadDate: string;
  customerName: string;
  phone: string;
  alternatePhone: string;
  email: string;
  city: string;
  state: string;
  source: 'Inbound Call' | 'Outbound Call' | 'Walk-In' | 'Website' | 'Referral' | 'Campaign';
  interestedModelId: string;
  interestedModelName: string;
  callStatus: TelecallingLeadStatus;
  priority: 'Low' | 'Medium' | 'High';
  nextFollowUpDate: string;
  assignedTo: string;
  callNotes: string;
  callAttempts: number;
  convertedCustomerId?: string;
  convertedSalesOrderId?: string;
  convertedSalesOrderNumber?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type ServiceCallStatus =
  | 'Open'
  | 'Assigned'
  | 'Job Card Created'
  | 'Resolved'
  | 'Closed';

export interface CustomerServiceCall {
  id: string;
  companyId: string;
  branchId: string;
  callNumber: string;
  callDate: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  vehicleSerialId: string;
  chassisNumber: string;
  vehicleModel: string;
  issueCategory:
    | 'Battery'
    | 'Motor'
    | 'Controller'
    | 'Charger'
    | 'Body / Frame'
    | 'Electrical'
    | 'Tyre / Brake'
    | 'General Service'
    | 'Warranty Enquiry';
  issueSummary: string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  callStatus: ServiceCallStatus;
  followUpDate: string;
  assignedTo: string;
  resolutionNotes: string;
  linkedJobCardId?: string;
  linkedJobCardNumber?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export type RepairReplacementType = 'Repair' | 'Warranty Replacement' | 'Goodwill Replacement';

export interface RepairReplacementRequest {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  requestNumber: string;
  requestDate: string;
  requestType: RepairReplacementType;
  serviceJobId: string;
  jobCardNumber: string;
  warrantyRecordId?: string;
  customerName: string;
  chassisNumber: string;
  partProductId: string;
  partProductCode: string;
  partProductName: string;
  quantity: number;
  estimatedCost: number;
  oldSerialNumber: string;
  newSerialNumber: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Issued';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  approvalRemarks?: string;
  approvalHistory?: ApprovalHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

// ---------------------------------------------------------------------------
// Super Admin Unrestricted Control System Types
// ---------------------------------------------------------------------------
export interface RecycleBinItem {
  id: string;
  companyId: string;
  originalCollection: string;
  originalDocId: string;
  moduleName: string;
  recordLabel: string;
  financialYear?: string;
  isLegallyProtectedFinancial: boolean;
  recordSnapshot: Record<string, unknown>;
  deletedByUid: string;
  deletedByEmail: string;
  deletedByName: string;
  deleteReason: string;
  status: 'deleted' | 'restored' | 'permanently_deleted';
  deletedAt?: unknown;
  restoredAt?: unknown;
  restoredBy?: string;
  restoredByName?: string;
  permanentlyDeletedAt?: unknown;
  permanentlyDeletedBy?: string;
  permanentlyDeletedByName?: string;
  permanentDeleteReason?: string;
}

export interface RecordFieldDiff {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface RecordEditHistoryEntry {
  id: string;
  companyId: string;
  module: string;
  collectionName: string;
  recordId: string;
  recordLabel: string;
  action:
    | 'UPDATE'
    | 'SOFT_DELETE'
    | 'RESTORE'
    | 'PERMANENT_DELETE'
    | 'CANCEL_DOC'
    | 'REOPEN_DOC'
    | 'APPROVAL_OVERRIDE'
    | 'USER_CONTROL'
    | 'FY_CHANGE'
    | 'COMPANY_CONTROL'
    | 'BACKUP_EXPORT'
    | 'BACKUP_RESTORE';
  reason: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  changedFields: RecordFieldDiff[];
  financialYear?: string;
  editedByUid: string;
  editedByEmail: string;
  editedByName: string;
  clientDeviceInfo: string;
  createdAt?: unknown;
}

export interface LoginHistoryEntry {
  id: string;
  companyId: string;
  userId: string;
  userEmail: string;
  userName: string;
  eventType: 'LOGIN' | 'LOGOUT' | 'LOCKED_ATTEMPT' | 'DISABLED_ATTEMPT';
  authProvider: string;
  clientDeviceInfo: string;
  createdAt?: unknown;
}

export interface FinancialYearRecord {
  id: string;
  companyId: string;
  code: string; // e.g., '2026-27'
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: 'open' | 'closed' | 'locked';
  isCurrent: boolean;
  allowOrdinaryEdits: boolean;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
}

export interface BackupSnapshotRecord {
  id: string;
  companyId: string;
  snapshotName: string;
  snapshotType: 'manual_export' | 'pre_restore' | 'pre_major_change';
  collectionsIncluded: string[];
  totalRecords: number;
  checksum: string;
  notes: string;
  createdByUid: string;
  createdByEmail: string;
  createdByName: string;
  createdAt?: unknown;
}

export const OFFICIAL_LOGO_PATH =
  '/assets/aistudio/file_0000000084888211a66cb870a30d4aae_23862516.png';

export const BOOTSTRAP_ADMIN_EMAIL = 'novanmotors@gmail.com';
export const DEFAULT_COMPANY_ID = 'novan-motors-main';
