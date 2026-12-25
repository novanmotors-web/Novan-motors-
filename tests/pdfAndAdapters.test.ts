import { describe, expect, it } from 'vitest';
import {
  buildPdfFilename,
  computeIndianFinancialYear,
  formatInrPdf,
} from '../src/types/printDocument.ts';
import {
  buildCustomerLedgerDocument,
  buildDealerStatementDocument,
  buildDispatchChallanDocument,
  buildExpenseVoucherDocument,
  buildGatePassChallanDocument,
  buildGrnDocument,
  buildImportShipmentDocument,
  buildJournalVoucherDocument,
  buildProductionOrderDocument,
  buildPurchaseOrderDocument,
  buildQualityCheckDocument,
  buildSalesInvoiceDocument,
  buildSalesOrderDocument,
  buildServiceDocument,
  buildSmartCardSheetDocument,
  buildStockJournalDocument,
  buildStockTransferDocument,
  buildSupplierLedgerDocument,
  buildVehicleModelConfigDocument,
  buildWarrantyCertificateDocument,
} from '../src/utils/printAdapters.ts';
import { generateDocumentPdf } from '../src/utils/pdfExport.ts';
import type { SalesInvoice } from '../src/types/erp.ts';

function makeInvoice(itemCount = 2, invoiceNumber = 'INV-0001'): SalesInvoice {
  const items = Array.from({ length: itemCount }).map((_, idx) => ({
    productId: `p-${idx}`,
    productCode: `NM-${idx + 1}`,
    productName: `NOVAN E-Rickshaw Component ${idx + 1}`,
    hsnCode: '87038010',
    unit: 'NOS',
    quantity: 1,
    rate: 10000,
    discountPercent: 5,
    taxableValue: 9500,
    gstRate: 12,
    cgstAmount: 570,
    sgstAmount: 570,
    igstAmount: 0,
    totalAmount: 10640,
  }));
  const taxableTotal = items.reduce((s, i) => s + i.taxableValue, 0);
  const cgstTotal = items.reduce((s, i) => s + i.cgstAmount, 0);
  const sgstTotal = items.reduce((s, i) => s + i.sgstAmount, 0);
  const grandTotal = Math.round(taxableTotal + cgstTotal + sgstTotal);

  return {
    id: `inv-${invoiceNumber}`,
    companyId: 'novan-motors-main',
    branchId: 'br-1',
    warehouseId: 'wh-1',
    invoiceNumber,
    invoiceDate: '2026-05-12',
    invoiceType: 'Tax Invoice',
    partyType: 'Dealer',
    partyId: 'dlr-1',
    partyName: 'Test Mobility Dealers',
    partyGstin: '19ABCDE1234F1Z5',
    billingAddress: 'Salt Lake Sector V, Kolkata',
    shippingAddress: '',
    placeOfSupply: 'West Bengal',
    isInterState: false,
    items,
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal: 0,
    roundOff: 0,
    grandTotal,
    amountPaid: 5000,
    balanceDue: grandTotal - 5000,
    amountInWords: '',
    allocatedSerialIds: [],
    status: 'Partially Paid',
    createdBy: 'tester',
    updatedBy: 'tester',
  };
}

describe('Print Preview helpers & adapters', () => {
  it('computes Indian Financial Year accurately across April boundary', () => {
    expect(computeIndianFinancialYear('2026-03-31')).toBe('2025-26');
    expect(computeIndianFinancialYear('2026-04-01')).toBe('2026-27');
    expect(computeIndianFinancialYear('2026-12-20')).toBe('2026-27');
  });

  it('builds clean standardized PDF filenames and ASCII-safe PDF currency', () => {
    expect(
      buildPdfFilename({ filenamePrefix: 'NOVAN_SALES_INVOICE', docNumber: 'INV/2026-0001' }),
    ).toBe('NOVAN_SALES_INVOICE_INV_2026-0001.pdf');
    expect(formatInrPdf(123456.5)).toBe('Rs. 1,23,456.50');
  });

  it('builds valid PrintableDocument payloads for all 17 ERP document types', () => {
    const inv = makeInvoice(2, 'INV-0001');
    const proforma = buildSalesOrderDocument({
      id: 'so-1',
      companyId: 'c1',
      branchId: 'b1',
      warehouseId: 'w1',
      orderNumber: 'QT-001',
      orderDate: '2026-05-01',
      deliveryDate: '2026-05-15',
      partyType: 'Dealer',
      partyId: 'dlr-1',
      partyName: 'Dealer A',
      partyState: 'West Bengal',
      partyGstin: '',
      items: inv.items,
      subtotal: 19000,
      totalTax: 2280,
      grandTotal: 21280,
      status: 'Quotation',
      createdBy: 'u',
      updatedBy: 'u',
    });
    expect(proforma.docType).toBe('proforma_invoice');
    expect(buildSalesInvoiceDocument(inv).docType).toBe('sales_invoice');
    expect(buildSalesInvoiceDocument(inv).gstSummary?.length).toBeGreaterThan(0);

    const po = {
      id: 'po-1',
      companyId: 'c1',
      branchId: 'b1',
      warehouseId: 'w1',
      poNumber: 'PO-001',
      poDate: '2026-05-02',
      expectedDeliveryDate: '2026-05-20',
      supplierId: 'sup-1',
      supplierName: 'Battery Corp',
      supplierState: 'West Bengal',
      paymentTerms: '30 Days',
      remarks: '',
      items: [
        {
          productId: 'p1',
          productCode: 'BAT-48',
          productName: 'Lithium Battery',
          hsnCode: '8507',
          quantity: 10,
          receivedQuantity: 0,
          unitRate: 15000,
          discountPercent: 0,
          gstRate: 18,
          taxableValue: 150000,
          gstAmount: 27000,
          totalAmount: 177000,
        },
      ],
      subtotal: 150000,
      totalGst: 27000,
      grandTotal: 177000,
      status: 'Approved' as const,
      createdBy: 'u',
      updatedBy: 'u',
    };
    expect(buildPurchaseOrderDocument(po).docType).toBe('purchase_order');
    expect(buildPurchaseOrderDocument(po, { asPurchaseInvoice: true }).docType).toBe('purchase_invoice');

    expect(
      buildGrnDocument({
        id: 'g1',
        companyId: 'c1',
        branchId: 'b1',
        warehouseId: 'w1',
        grnNumber: 'GRN-001',
        poId: 'po-1',
        poNumber: 'PO-001',
        supplierId: 'sup-1',
        supplierName: 'Battery Corp',
        supplierInvoiceNumber: 'SB-99',
        invoiceDate: '2026-05-10',
        receivedDate: '2026-05-11',
        items: [],
        remarks: '',
        status: 'POSTED',
        createdBy: 'u',
        updatedBy: 'u',
      }).docType,
    ).toBe('grn');

    expect(
      buildDispatchChallanDocument({
        id: 'd1',
        companyId: 'c1',
        warehouseId: 'w1',
        dispatchNumber: 'DSP-001',
        dispatchDate: '2026-05-12',
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-0001',
        dealerId: 'dlr-1',
        dealerName: 'Dealer A',
        transporterId: 't1',
        transporterName: 'Safe Cargo',
        truckNumber: 'WB01AB1234',
        driverName: 'Ramesh',
        lrNumber: 'LR-11',
        vehicleSerialIds: [],
        chassisNumbers: ['NM-CH-001'],
        quantity: 1,
        remarks: '',
        status: 'Planned',
        createdBy: 'u',
        updatedBy: 'u',
      }).docType,
    ).toBe('outdoor_challan');

    expect(
      buildGatePassChallanDocument({
        id: 'gp1',
        companyId: 'c1',
        warehouseId: 'w1',
        gatePassNumber: 'GP-001',
        gatePassDate: '2026-05-12',
        gatePassType: 'Material Outward',
        partyName: 'Dealer A',
        address: '',
        vehicleNumber: 'WB01',
        driverName: '',
        materialDetails: '2 Motors',
        quantity: 2,
        chassisNumber: '',
        referenceInvoice: '',
        referenceDispatch: '',
        purpose: '',
        authorizedBy: 'Admin',
        securityVerified: false,
        securityVerifiedBy: '',
        expectedReturnDate: '',
        actualReturnDate: '',
        remarks: '',
        status: 'Issued',
        createdBy: 'u',
      }).qrValue,
    ).toContain('NOVAN-GP|GP-001');

    expect(
      buildStockTransferDocument({
        id: 'tr1',
        companyId: 'c1',
        transferNumber: 'TR-001',
        transferDate: '2026-05-12',
        sourceWarehouseId: 'w1',
        sourceWarehouseName: 'WH A',
        destinationWarehouseId: 'w2',
        destinationWarehouseName: 'WH B',
        productId: 'p1',
        productCode: 'C1',
        productName: 'Charger',
        quantity: 5,
        remarks: '',
        status: 'Requested',
        createdBy: 'u',
        updatedBy: 'u',
      }).docType,
    ).toBe('stock_transfer_challan');

    const job = {
      id: 'j1',
      companyId: 'c1',
      branchId: 'b1',
      warehouseId: 'w1',
      jobCardNumber: 'JC-001',
      serviceDate: '2026-05-12',
      vehicleSerialId: '',
      vehicleNumber: 'WB01',
      chassisNumber: 'CH-1',
      motorNumber: 'MT-1',
      vehicleModel: 'NV-Max',
      customerName: 'Rahul',
      customerPhone: '9999999999',
      dealerName: '',
      complaint: 'Brake check',
      technicianName: 'Amit',
      sparePartsIssued: [],
      labourCharges: 300,
      partsTotal: 0,
      grandTotal: 300,
      feedback: '',
      status: 'Pending' as const,
      createdBy: 'u',
      updatedBy: 'u',
    };
    expect(buildServiceDocument(job, 'job_card').docType).toBe('service_job_card');
    expect(buildServiceDocument(job, 'inward').docType).toBe('service_inward_challan');
    expect(buildServiceDocument(job, 'delivery').docType).toBe('service_delivery_challan');

    expect(
      buildJournalVoucherDocument({
        id: 'jv1',
        companyId: 'c1',
        voucherNumber: 'PMT-001',
        voucherType: 'Payment',
        entryDate: '2026-05-12',
        referenceType: 'Manual',
        referenceId: '',
        referenceNumber: '',
        narration: 'Supplier payment',
        lines: [{ accountId: '1', accountCode: '1001', accountName: 'Cash', debit: 0, credit: 500 }],
        totalDebit: 500,
        totalCredit: 500,
        createdBy: 'u',
      }).docType,
    ).toBe('payment_voucher');

    expect(
      buildExpenseVoucherDocument({
        id: 'e1',
        companyId: 'c1',
        branchId: 'b1',
        warehouseId: 'w1',
        voucherNumber: 'EXP-001',
        expenseDate: '2026-05-12',
        category: 'Electricity',
        description: 'Plant bill',
        amount: 2000,
        gstAmount: 0,
        totalAmount: 2000,
        paymentMode: 'Bank',
        status: 'Approved',
        createdBy: 'u',
      }).docType,
    ).toBe('expense_voucher');

    expect(buildStockJournalDocument([]).docType).toBe('stock_journal');

    expect(
      buildCustomerLedgerDocument(
        {
          id: 'c1',
          companyId: 'co',
          code: 'CUST-1',
          name: 'Customer One',
          phone: '',
          email: '',
          gstin: '',
          billingAddress: '',
          shippingAddress: '',
          state: '',
          pincode: '',
          creditLimit: 0,
          openingBalance: 0,
          currentBalance: 0,
          status: 'active',
          createdBy: 'u',
          updatedBy: 'u',
        },
        [inv],
      ).docType,
    ).toBe('customer_ledger');

    expect(
      buildSupplierLedgerDocument(
        {
          id: 's1',
          companyId: 'co',
          code: 'SUP-1',
          name: 'Supplier One',
          contactPerson: '',
          phone: '',
          email: '',
          gstin: '',
          pan: '',
          address: '',
          state: '',
          bankName: '',
          bankAccountNumber: '',
          bankIfsc: '',
          paymentTerms: '',
          openingBalance: 0,
          payableAmount: 177000,
          isImportSupplier: false,
          country: 'India',
          status: 'active',
          createdBy: 'u',
          updatedBy: 'u',
        },
        [po],
      ).docType,
    ).toBe('supplier_ledger');

    expect(
      buildDealerStatementDocument(
        {
          id: 'dlr-1',
          companyId: 'co',
          code: 'DLR-1',
          name: 'Dealer One',
          contactPerson: '',
          phone: '',
          email: '',
          gstin: '',
          address: '',
          state: '',
          pincode: '',
          creditLimit: 500000,
          openingBalance: 0,
          outstandingAmount: inv.balanceDue,
          status: 'active',
          createdBy: 'u',
          updatedBy: 'u',
        },
        [inv],
      ).docType,
    ).toBe('dealer_statement');
  });

  it('generates a real multi-page vector PDF even with missing logo & empty optional fields', async () => {
    const longInv = makeInvoice(48, 'INV-0048');
    const doc = buildSalesInvoiceDocument(longInv);
    const res = await generateDocumentPdf(doc, null, { skipSave: true });
    expect(res.ok).toBe(true);
    expect(res.filename).toBe('NOVAN_SALES_INVOICE_INV-0048.pdf');
    expect(res.pageCount).toBeGreaterThanOrEqual(2);
    expect(res.pdfHeader?.startsWith('%PDF-')).toBe(true);
    expect((res.byteLength ?? 0) > 2000).toBe(true);

    // Also verify single-page minimal/empty invoice PDF generates cleanly
    const emptyInv = makeInvoice(0, 'INV-EMPTY');
    const emptyRes = await generateDocumentPdf(buildSalesInvoiceDocument(emptyInv), null, {
      skipSave: true,
    });
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.pageCount).toBe(1);
    expect(emptyRes.pdfHeader?.startsWith('%PDF-')).toBe(true);
  });

  it('builds valid PrintableDocuments and PDFs for Model Config, Imports, Production, QC, Warranty & Smart Card', async () => {
    const modelDoc = buildVehicleModelConfigDocument(
      {
        id: 'vm-1',
        companyId: 'c1',
        modelCode: 'VL-001',
        modelName: 'NOVAN A1-SP-FLEXI',
        category: 'Passenger E-Rickshaw',
        vehicleType: '3-Wheeler EV',
        brand: 'NOVAN MOTORS',
        description: 'Flagship passenger EV',
        seatingOrLoadCapacity: '4+1',
        motorWatt: 1200,
        motorType: 'BLDC',
        controllerSpec: '48V 24T',
        batteryConfigSpec: '48V',
        chargerSpec: '48V 15A',
        warrantyPolicy: '12 Months Vehicle / 18 Months Battery',
        hsnCode: '8703',
        gstRate: 5,
        standardPurchasePrice: 70000,
        standardSellingPrice: 95000,
        linkedProductId: '',
        config: {
          colourIds: ['col-1'],
          batteryIds: ['bat-1'],
          chargerIds: ['chg-1'],
          defaultColourId: 'col-1',
          defaultBatteryId: 'bat-1',
          defaultChargerId: 'chg-1',
          approvedBomId: '',
          warrantyPolicy: '12 Months',
          hsnCode: '8703',
          gstRate: 5,
        },
        status: 'active',
        createdBy: 'u',
        updatedBy: 'u',
      },
      {
        colours: [
          {
            id: 'col-1',
            companyId: 'c1',
            colourCode: 'CLR-001',
            colourName: 'Deep Maroon',
            hexCode: '#5B1026',
            description: 'Gloss metallic',
            status: 'active',
            createdBy: 'u',
            updatedBy: 'u',
          },
        ],
        batteries: [
          {
            id: 'bat-1',
            companyId: 'c1',
            batteryCode: 'BAT-001',
            batteryName: '48V 100Ah LFP',
            brand: 'NOVAN',
            batteryType: 'Traction',
            voltage: '48V',
            capacityAh: 100,
            chemistry: 'Lithium',
            quantityPerVehicle: 1,
            warrantyMonths: 18,
            hsnCode: '8507',
            gstRate: 18,
            purchasePrice: 30000,
            sellingPrice: 36000,
            description: '',
            status: 'active',
            createdBy: 'u',
            updatedBy: 'u',
          },
        ],
        chargers: [
          {
            id: 'chg-1',
            companyId: 'c1',
            chargerCode: 'CHG-001',
            chargerName: '48V 18A Smart Charger',
            brand: 'NOVAN',
            chargerType: 'Automatic',
            inputVoltage: '220V AC',
            outputVoltage: '48V DC',
            outputCurrentAmp: 18,
            connectorType: 'Anderson SB50',
            compatibleBatteryType: 'Lithium',
            warrantyMonths: 6,
            hsnCode: '8504',
            gstRate: 18,
            purchasePrice: 3500,
            sellingPrice: 4500,
            description: '',
            status: 'active',
            createdBy: 'u',
            updatedBy: 'u',
          },
        ],
        boms: [],
      },
    );
    expect(modelDoc.rows).toHaveLength(3);
    expect(modelDoc.filenamePrefix).toBe('NOVAN_MODEL_CONFIG');

    const impDoc = buildImportShipmentDocument({
      id: 'imp-1',
      companyId: 'c1',
      warehouseId: 'wh-1',
      shipmentNumber: 'NM/IMP/0001',
      supplierId: 'sup-1',
      supplierName: 'Global EV Parts Ltd',
      countryOfOrigin: 'China',
      currency: 'USD',
      exchangeRate: 84.5,
      proformaInvoiceNo: 'PI-1',
      commercialInvoiceNo: 'CI-1',
      packingListNo: 'PL-1',
      billOfLadingNo: 'BL-1',
      containerNumber: 'MSCU1234567',
      shippingLine: 'MSC',
      portOfLoading: 'Shenzhen',
      portOfDischarge: 'Kolkata Port',
      etaDate: '2026-06-15',
      actualArrivalDate: '',
      billOfEntryNo: 'BOE-1',
      allocationBasis: 'value',
      freightCostInr: 40000,
      insuranceCostInr: 5000,
      customsDutyInr: 35000,
      portClearingInr: 10000,
      items: [
        {
          productId: 'p1',
          productName: 'BLDC Motor 1200W',
          quantity: 10,
          foreignUnitPrice: 100,
          baseInrValue: 84500,
          allocatedChargesInr: 90000,
          landedUnitCostInr: 17450,
        },
      ],
      totalLandedCostInr: 174500,
      status: 'In Transit',
      createdBy: 'u',
      updatedBy: 'u',
    });
    expect(impDoc.docType).toBe('purchase_invoice');
    expect(impDoc.rows).toHaveLength(1);

    const prdDoc = buildProductionOrderDocument(
      {
        id: 'po-1',
        companyId: 'c1',
        branchId: 'b1',
        warehouseId: 'w1',
        orderNumber: 'NM/PRD/0001',
        productionDate: '2026-06-10',
        bomId: 'bom-1',
        vehicleModel: 'NOVAN A1',
        colour: 'Deep Maroon',
        finishedProductId: 'fp-1',
        plannedQuantity: 5,
        completedQuantity: 1,
        assemblyOperator: 'Raj',
        totalMaterialCost: 250000,
        labourOverheadCost: 5000,
        unitProductionCost: 51000,
        status: 'Assembling',
        remarks: '',
        createdBy: 'u',
        updatedBy: 'u',
      },
      [
        {
          id: 'vs-1',
          companyId: 'c1',
          warehouseId: 'w1',
          productionOrderId: 'po-1',
          productId: 'fp-1',
          vehicleModel: 'NOVAN A1',
          colour: 'Deep Maroon',
          vehicleNumber: 'NM-EV-101',
          chassisNumber: 'NVMCH202600001',
          motorNumber: 'NVMMTR00001',
          controllerNumber: 'NVMCTL00001',
          batteryNumber: 'NVMBAT00001',
          batteryDetails: '48V',
          controllerDetails: '24T',
          productionDate: '2026-06-10',
          assemblyOperator: 'Raj',
          qualityInspector: '',
          qcStatus: 'Pending',
          lifecycleStatus: 'In Assembly',
          createdBy: 'u',
        },
      ],
    );
    expect(prdDoc.rows).toHaveLength(1);

    const qcDoc = buildQualityCheckDocument({
      id: 'qc-1',
      companyId: 'c1',
      inspectionNumber: 'NM/QC/0001',
      productionOrderId: 'po-1',
      vehicleSerialId: 'vs-1',
      vehicleNumber: 'NM-EV-101',
      chassisNumber: 'NVMCH202600001',
      vehicleModel: 'NOVAN A1',
      stage: 'Final Inspection',
      inspector: 'Arjun',
      inspectionDate: '2026-06-12',
      checklistResults: [
        { item: 'Chassis weld', passed: true },
        { item: 'Brake test', passed: true },
      ],
      testResult: 'Passed',
      defects: '',
      correctiveAction: '',
      remarks: '',
      createdBy: 'u',
    });
    expect(qcDoc.qrValue).toContain('NOVAN-QC|NM/QC/0001');

    const warDoc = buildWarrantyCertificateDocument({
      id: 'war-1',
      companyId: 'c1',
      registrationNumber: 'WAR-2026-0001',
      vehicleSerialId: 'vs-1',
      vehicleNumber: 'NM-EV-101',
      chassisNumber: 'NVMCH202600001',
      componentType: 'Complete Vehicle',
      componentSerialNumber: 'NVMCH202600001',
      customerName: 'Test Owner',
      dealerName: 'Novan Dealer',
      invoiceNumber: 'INV-0001',
      invoiceDate: '2026-06-13',
      startDate: '2026-06-13',
      durationMonths: 12,
      expiryDate: '2027-06-13',
      claims: [],
      status: 'Active',
      createdBy: 'u',
    });
    expect(warDoc.qrValue).toContain('NOVAN-WAR|WAR-2026-0001');

    const scDoc = buildSmartCardSheetDocument({
      id: 'sc-1',
      companyId: 'c1',
      cardNumber: 'NM-SC-2026-0001',
      vehicleSerialId: 'vs-1',
      vehicleNumber: 'NM-EV-101',
      chassisNumber: 'NVMCH202600001',
      motorNumber: 'NVMMTR00001',
      controllerDetails: 'NVMCTL00001',
      batteryDetails: 'NVMBAT00001',
      vehicleModel: 'NOVAN A1',
      colour: 'Deep Maroon',
      dealerName: 'Novan Dealer',
      customerName: 'Test Owner',
      invoiceNumber: 'INV-0001',
      saleDate: '2026-06-13',
      warrantyStartDate: '2026-06-13',
      warrantyEndDate: '2027-06-13',
      reprintCount: 1,
      createdBy: 'u',
    });
    expect(scDoc.rows.length).toBeGreaterThanOrEqual(8);

    // Ensure every new adapter generates a valid PDF binary
    for (const d of [modelDoc, impDoc, prdDoc, qcDoc, warDoc, scDoc]) {
      const pdf = await generateDocumentPdf(d, null, { skipSave: true });
      expect(pdf.ok).toBe(true);
      expect(pdf.pdfHeader?.startsWith('%PDF-')).toBe(true);
    }
  });
});
