/**
 * Invoice/Estimate Generation Utility
 * Generates PDF invoices, estimates, and tax invoices
 */

const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const { LOGO_PATH } = require('../config/brand');

// DejaVu Sans supports the ₹ (Rupee) Unicode character; built-in Helvetica does not.
// Fonts are bundled with the project to avoid relying on system-installed fonts.
const FONT_REGULAR = path.join(__dirname, '../assets/fonts/DejaVuSans.ttf');
const FONT_BOLD    = path.join(__dirname, '../assets/fonts/DejaVuSans-Bold.ttf');

/**
 * Helper: get current IST date-time string
 */
function getISTDateTime() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

class InvoiceGenerator {
  /**
   * Generate Estimate PDF
   */
  static async generateEstimate(bookingData, products, transactions = [], paymentSummary = {}, outputPath, chargesSummary = {}) {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const stream = fs.createWriteStream(outputPath);
      
      doc.pipe(stream);

      // ─── Header with Logo ───
      doc.image(LOGO_PATH, 40, 28, { width: 110, height: 38, fit: [110, 38] });

      doc.fontSize(8).font(FONT_REGULAR)
        .fillColor('#000000')
        .text('23, 1st Floor, Shobhagapura, Main 100 Feet Road,', 40, 68)
        .text('Near SBI Bank, Udaipur (Raj.), 313001', 40, 78);

      // Contact Information — use WhatsApp symbol to save space
      // Column layout: WhatsApp | Call | GPay  (left-to-right, compact)
      const contactY = 38;
      doc.fontSize(7).font(FONT_BOLD);
      // WhatsApp symbol (📞 prefix) + number — compact single line
      doc.text('\u260E 8696521097', 200, contactY);          // ☎ WhatsApp number
      doc.text('Call: 7877538766', 200, contactY + 10);
      doc.text('GPay: 9950545800', 200, contactY + 20);

      // Order ID and Shop Timings (Right side) — compact
      doc.fontSize(9)
        .text(`Order ID: ${bookingData.id}`, 390, 38);
      doc.fontSize(7)
        .text('Shop Timings:', 390, 52)
        .text('Mon-Sat: 11 AM-8 PM', 390, 61)
        .text('Sunday Closed', 390, 70);

      // Generation Date/Time (IST)
      doc.fontSize(7).font(FONT_REGULAR)
        .text(`Generated: ${getISTDateTime()}`, 390, 80);

      // ─── Booking and Customer Details — Compact ───
      const detailsY = 95;
      doc.fontSize(8).font(FONT_BOLD)
        .text('Booking Date:', 40, detailsY)
        .font(FONT_REGULAR)
        .text(new Date(bookingData.booking_date).toLocaleDateString('en-GB'), 120, detailsY);

      doc.font(FONT_BOLD)
        .text('Customer:', 280, detailsY)
        .font(FONT_REGULAR)
        .text(bookingData.customer_name, 330, detailsY);
      
      // Phone numbers on next line
      let phoneNumbers = [];
      if (bookingData.customer_phone) {
        phoneNumbers.push(bookingData.customer_phone);
      }
      if (bookingData.alternate_phone) {
        phoneNumbers.push(bookingData.alternate_phone);
      }
      const phoneY = detailsY + 12;
      if (phoneNumbers.length > 0) {
        doc.fontSize(7).text(phoneNumbers.join(', '), 280, phoneY);
      }

      // Address section — only show if user provided an address (no hardcoded fallback)
      const addressStartY = phoneY + 10;
      if (bookingData.customer_address) {
        doc.fontSize(7).font(FONT_BOLD)
          .text('Address:', 280, addressStartY)
          .font(FONT_REGULAR)
          .text(bookingData.customer_address, 320, addressStartY, { width: 230 });
      }

      // ─── Products Table ───
      const tableTop = addressStartY + 15;
      
      // Table Headers
      doc.fontSize(8).font(FONT_BOLD);
      doc.text('S.NO.', 40, tableTop)
        .text('ITEMS', 70, tableTop)
        .text('QTY', 250, tableTop)
        .text('RENT', 290, tableTop)
        .text('DISC', 370, tableTop)
        .text('TOTAL', 450, tableTop);

      // Table Line
      doc.moveTo(40, tableTop + 12)
        .lineTo(555, tableTop + 12)
        .stroke();

      // Table Rows — tight spacing
      let currentY = tableTop + 15;
      doc.fontSize(7).font(FONT_REGULAR);
      
      let calculatedSubtotal = 0;
      let totalDiscount = 0;
      
      products.forEach((product, index) => {
        const quantity = parseFloat(product.quantity) || 1;
        const originalRent = parseFloat(product.rent) || 0;
        const discountAmt = parseFloat(product.discount_amount) || 0;
        const effectiveRent = product.effective_rent != null ? parseFloat(product.effective_rent) : (originalRent - discountAmt);
        const total = effectiveRent * quantity;
        calculatedSubtotal += total;
        totalDiscount += discountAmt * quantity;
        
        // Format: "Product Name - Product Code (Size)"
        const sizeLabel = product.size ? ` (${product.size})` : '';
        const itemName = `${product.name} - ${product.code || ''}${sizeLabel}`;

        // Get pickup and drop dates for this product
        const pickupDate = product.booked_from ? new Date(product.booked_from).toLocaleDateString('en-GB') : 
                          bookingData.booked_from ? new Date(bookingData.booked_from).toLocaleDateString('en-GB') : '';
        const dropDate = product.booked_to ? new Date(product.booked_to).toLocaleDateString('en-GB') : 
                        bookingData.booked_to ? new Date(bookingData.booked_to).toLocaleDateString('en-GB') : '';
        const dateRange = pickupDate && dropDate ? `${pickupDate} - ${dropDate}` : '';

        // Show original rent, discount, and effective total
        const discountDisplay = discountAmt > 0 ? `-₹${discountAmt.toFixed(0)}` : '-';

        doc.text(index + 1, 40, currentY)
          .text(itemName, 70, currentY, { width: 170 })
          .text(quantity.toString(), 250, currentY)
          .text(`₹${originalRent.toFixed(2)}`, 290, currentY)
          .text(discountDisplay, 370, currentY)
          .text(`₹${total.toFixed(2)}`, 450, currentY);

        // Add pickup and drop dates below the item
        currentY += 10;
        if (dateRange) {
          doc.fontSize(7).font(FONT_BOLD)
            .fillColor('#000000')
            .text(`Pickup: ${pickupDate} | Drop: ${dropDate}`, 70, currentY)
            .fillColor('#000000');
        }

        currentY += 12;
      });

      // ─── Totals ───
      currentY += 5;
      doc.moveTo(40, currentY)
        .lineTo(555, currentY)
        .stroke();
      currentY += 5;

      doc.fontSize(8).font(FONT_BOLD)
        .text('Subtotal', 310, currentY)
        .text(`₹${calculatedSubtotal.toFixed(2)}`, 450, currentY);

      // Show total discount if any
      if (totalDiscount > 0) {
        currentY += 14;
        doc.font(FONT_REGULAR).fillColor('#008800')
          .text(`Discount Applied`, 310, currentY)
          .text(`-₹${totalDiscount.toFixed(2)}`, 450, currentY);
        doc.fillColor('#000000');
      }

      // Show Transportation Charges only if opted AND charge > 0
      const transportCharge = parseFloat(bookingData.transport_charge) || 0;
      const isTransportOpted = transportCharge > 0;
      
      if (isTransportOpted && transportCharge > 0) {
        currentY += 14;
        doc.font(FONT_REGULAR)
          .text('Local Transportation', 310, currentY, { width: 130 })
          .text(`₹${transportCharge.toFixed(2)}`, 450, currentY);
      }

      currentY += 14;
      doc.font(FONT_BOLD)
        .text('Total Rent', 310, currentY)
        .text(`₹${(calculatedSubtotal + transportCharge).toFixed(2)}`, 450, currentY);

      // ─── Payment Details Section ───
      currentY += 20;
      doc.fontSize(10).font(FONT_BOLD)
        .text('PAYMENT DETAILS:', 40, currentY);

      currentY += 14;
      const totalRent = paymentSummary.totals?.rent_due ? 
        parseFloat(paymentSummary.totals.rent_due) + parseFloat(paymentSummary.totals.rent_paid) :
        (calculatedSubtotal + transportCharge);
      const securityDeposit = paymentSummary.totals?.security_due ?
        parseFloat(paymentSummary.totals.security_due) + parseFloat(paymentSummary.totals.security_paid) :
        products.reduce((sum, p) => sum + (parseFloat(p.security_deposit) || 0), 0);
      const totalRequired = totalRent + securityDeposit;
      
      // Calculate Advance Paid (sum of all payment transactions only, excluding refunds and adjustments)
      const advancePaid = transactions && transactions.length > 0
        ? transactions
            .filter(t => t.type === 'payment')
            .reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)
        : (parseFloat(paymentSummary.totals?.total_paid) || 0);
      
      // Payment details — two-column layout with aligned values
      const labelX = 40;
      const valueX = 170;
      
      doc.fontSize(8).font(FONT_BOLD)
        .text('Subtotal (Rent):', labelX, currentY)
        .font(FONT_REGULAR)
        .text(`₹${totalRent.toFixed(2)}`, valueX, currentY);

      currentY += 14;
      doc.font(FONT_BOLD)
        .text('Security Deposit:', labelX, currentY)
        .font(FONT_REGULAR)
        .text(`₹${securityDeposit.toFixed(2)}`, valueX, currentY);

      currentY += 14;
      doc.moveTo(labelX, currentY - 2)
        .lineTo(240, currentY - 2)
        .stroke();
      
      currentY += 4;
      doc.font(FONT_BOLD)
        .text('Total Required:', labelX, currentY)
        .font(FONT_REGULAR)
        .text(`₹${totalRequired.toFixed(2)}`, valueX, currentY);

      currentY += 16;
      doc.font(FONT_BOLD)
        .text('Advance Paid:', labelX, currentY)
        .font(FONT_REGULAR)
        .text(`₹${advancePaid.toFixed(2)}`, valueX, currentY);

      currentY += 14;
      doc.moveTo(labelX, currentY - 2)
        .lineTo(240, currentY - 2)
        .stroke();
      
      currentY += 4;
      const balanceDue = totalRequired - advancePaid;
      doc.font(FONT_BOLD)
        .text('Balance Due:', labelX, currentY)
        .font(FONT_REGULAR)
        .text(`₹${Math.max(0, balanceDue).toFixed(2)}`, valueX, currentY);

      // ─── Authorized Balance Section — BEFORE Payment History ───
      currentY += 18;
      const authLabelX = 300;
      const authValueX = 470;

      // Extract real values from chargesSummary
      const securityDue = chargesSummary?.security?.due || 0;
      const securityPaid = chargesSummary?.security?.paid || 0;
      const damageDue = chargesSummary?.damage_fee?.due || 0;
      const damagePaid = chargesSummary?.damage_fee?.paid || 0;
      const lostDue = chargesSummary?.lost_fee?.due || 0;
      const lostPaid = chargesSummary?.lost_fee?.paid || 0;
      const lateDue = chargesSummary?.late_fee?.due || 0;
      const latePaid = chargesSummary?.late_fee?.paid || 0;
      const totalRefundAmt = chargesSummary?.total_refunded || 0;

      // Total deposit = security paid by customer
      const totalDepositAmt = securityPaid;
      // Deductions = damage + lost + late charges (due amounts)
      const totalDeductions = damageDue + lostDue + lateDue;
      // Refundable = deposit minus deductions (or what was actually refunded)
      const refundableAmt = totalRefundAmt > 0 ? totalRefundAmt : Math.max(0, totalDepositAmt - totalDeductions);

      const formatAmt = (amt) => amt > 0 ? `₹${amt.toFixed(2)}` : 'Nil';

      doc.fontSize(9).font(FONT_BOLD)
        .text('AUTHORISED BALANCE AMT:', authLabelX, currentY);

      currentY += 14;
      doc.fontSize(8).font(FONT_REGULAR)
        .text('Total Deposit:', authLabelX, currentY)
        .text(formatAmt(totalDepositAmt), authValueX, currentY);

      currentY += 12;
      doc.text('Damage:', authLabelX, currentY)
        .text(formatAmt(damageDue), authValueX, currentY);

      currentY += 12;
      doc.text('Lost:', authLabelX, currentY)
        .text(formatAmt(lostDue), authValueX, currentY);

      currentY += 12;
      doc.text('Late Charges:', authLabelX, currentY)
        .text(formatAmt(lateDue), authValueX, currentY);

      currentY += 16;
      doc.font(FONT_BOLD)
        .text('Total Refund:', authLabelX, currentY)
        .text(formatAmt(refundableAmt), authValueX, currentY);

      // ─── Payment Transactions History ───
      if (transactions && transactions.length > 0) {
        currentY += 16;
        doc.fontSize(9).font(FONT_BOLD)
          .text('Payment History:', 40, currentY);

        currentY += 14;
        doc.fontSize(7).font(FONT_BOLD);
        doc.text('Date', 40, currentY)
          .text('Type', 110, currentY)
          .text('Method', 200, currentY)
          .text('Amount', 280, currentY)
          .text('Notes', 350, currentY);

        currentY += 10;
        doc.moveTo(40, currentY)
          .lineTo(555, currentY)
          .stroke();
        currentY += 4;

        doc.fontSize(7).font(FONT_REGULAR);
        transactions.forEach((transaction) => {
          const transDate = new Date(transaction.created_at).toLocaleDateString('en-GB');
          
          // Determine transaction type display
          let transType = 'Payment';
          if (transaction.type === 'refund') {
            transType = 'Refund';
          } else if (transaction.type === 'adjustment') {
            transType = 'Adjustment';
          } else if (transaction.transaction_type === 'exchange_upgrade') {
            transType = 'Exchange Upgrade';
          } else if (transaction.transaction_type === 'exchange_penalty') {
            transType = 'Exchange Penalty';
          } else if (transaction.transaction_type === 'downgrade_penalty') {
            transType = 'Downgrade Penalty';
          } else if (transaction.transaction_type === 'cancellation_penalty') {
            transType = 'Cancellation';
          }
          
          const transMethod = transaction.method || 'N/A';
          const transAmount = parseFloat(transaction.amount) || 0;
          const transNotes = transaction.notes || '-';
          
          doc.text(transDate, 40, currentY)
            .text(transType, 110, currentY)
            .text(transMethod, 200, currentY)
            .text(`₹${transAmount.toFixed(2)}`, 280, currentY)
            .text(transNotes.substring(0, 25) + (transNotes.length > 25 ? '...' : ''), 350, currentY, { width: 200 });

          currentY += 12;
          
          // Check if we need a new page (shouldn't happen with compact layout)
          if (currentY > 750) {
            doc.addPage();
            currentY = 40;
          }
        });

        currentY += 4;
        doc.moveTo(40, currentY)
          .lineTo(555, currentY)
          .stroke();
      }

      // ─── Payment Summary (refunds / adjustments) ───
      const totalRefunded = parseFloat(paymentSummary.total_refunds) || 0;
      const totalAdjustments = parseFloat(paymentSummary.total_adjustments) || 0;
      
      if (totalRefunded > 0 || totalAdjustments > 0) {
        currentY += 12;
        doc.fontSize(8).font(FONT_BOLD)
          .text('Payment Summary:', 40, currentY);

        if (totalRefunded > 0) {
          currentY += 12;
          doc.font(FONT_BOLD)
            .text('Total Refunded:', labelX, currentY)
            .font(FONT_REGULAR)
            .text(`₹${totalRefunded.toFixed(2)}`, valueX, currentY);
        }

        if (totalAdjustments > 0) {
          currentY += 12;
          doc.font(FONT_BOLD)
            .text('Total Adjustments:', labelX, currentY)
            .font(FONT_REGULAR)
            .text(`₹${totalAdjustments.toFixed(2)}`, valueX, currentY);
        }
      }

      // ─── Terms and Conditions ───
      currentY += 22;
      doc.fontSize(7).font(FONT_REGULAR)
        .fillColor('#666666')
        .text('NO CANCELLATION | NO EXCHANGE, NO REFUND', 40, currentY, { align: 'center', width: 515 });

      doc.end();

      stream.on('finish', () => resolve(outputPath));
      stream.on('error', reject);
    });
  }

  /**
   * Generate Invoice PDF (similar to Estimate)
   */
  static async generateInvoice(bookingData, products, transactions = [], paymentSummary = {}, outputPath, chargesSummary = {}) {
    // Same as estimate but with "INVOICE" header
    return this.generateEstimate(bookingData, products, transactions, paymentSummary, outputPath, chargesSummary);
  }

  /**
   * Generate Tax Invoice PDF
   */
  static async generateTaxInvoice(bookingData, products, transactions = [], paymentSummary = {}, outputPath, chargesSummary = {}) {
    // Similar to invoice but with GST details
    return this.generateEstimate(bookingData, products, transactions, paymentSummary, outputPath, chargesSummary);
  }

  /**
   * Generate Transaction Receipt PDF for a single transaction
   * @param {Object} bookingData - Booking row (with customer_name, customer_phone, etc.)
   * @param {Object} transaction - Single payment_transaction row
   * @param {string} outputPath - Where to write the PDF
   */
  static async generateTransactionReceipt(bookingData, transaction, outputPath) {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const stream = fs.createWriteStream(outputPath);

      doc.pipe(stream);

      // Header with Logo (same as invoice)
      doc.image(LOGO_PATH, 50, 30, { width: 120, height: 40, fit: [120, 40] });

      doc.fontSize(9).font(FONT_REGULAR)
        .fillColor('#000000')
        .text('23, 1st Floor, Shobhagapura, Main 100 Feet Road,', 50, 72)
        .text('Near SBI Bank, Udaipur (Raj.), 313001', 50, 84);

      // Contact Information — compact with symbol
      doc.fontSize(8).font(FONT_BOLD)
        .text('\u260E 8696521097', 250, 40)
        .text('Call: 7877538766', 250, 52)
        .text('GPay: 9950545800', 250, 64);

      // Order ID (Right side)
      doc.fontSize(9)
        .text(`Order ID: ${bookingData.id}`, 450, 40)
        .fontSize(7)
        .text('Shop Timings:', 450, 55)
        .text('Mon-Sat: 11 AM-8 PM', 450, 65)
        .text('Sunday Closed', 450, 75);

      // Generation time
      doc.fontSize(7).font(FONT_REGULAR)
        .text(`Generated: ${getISTDateTime()}`, 450, 85);

      // Title
      let currentY = 110;
      doc.fontSize(16).font(FONT_BOLD)
        .fillColor('#000000')
        .text('TRANSACTION RECEIPT', 50, currentY, { align: 'center', width: 495 });

      // Divider
      currentY += 25;
      doc.moveTo(50, currentY).lineTo(545, currentY).stroke();

      // Customer Details
      currentY += 15;
      doc.fontSize(10).font(FONT_BOLD).text('Customer Details:', 50, currentY);
      currentY += 18;
      doc.fontSize(10).font(FONT_REGULAR)
        .text(`Name: ${bookingData.customer_name || 'N/A'}`, 50, currentY);
      currentY += 15;
      let phoneNumbers = [];
      if (bookingData.customer_phone) phoneNumbers.push(bookingData.customer_phone);
      if (bookingData.alternate_phone) phoneNumbers.push(bookingData.alternate_phone);
      if (phoneNumbers.length > 0) {
        doc.text(`Phone: ${phoneNumbers.join(', ')}`, 50, currentY);
        currentY += 15;
      }
      // Only show address if the user provided one (no hardcoded fallback)
      if (bookingData.customer_address) {
        doc.text(`Address: ${bookingData.customer_address}`, 50, currentY, { width: 495 });
        currentY += 15;
      }

      // Divider
      currentY += 10;
      doc.moveTo(50, currentY).lineTo(545, currentY).stroke();

      // Transaction Details
      currentY += 15;
      doc.fontSize(11).font(FONT_BOLD).text('Transaction Details:', 50, currentY);
      currentY += 22;

      // Determine transaction type label
      let transTypeLabel = 'Payment';
      const tType = transaction.transaction_type || transaction.type || '';
      if (transaction.type === 'refund') transTypeLabel = 'Refund';
      else if (transaction.type === 'adjustment') transTypeLabel = 'Adjustment';
      else if (tType === 'exchange_upgrade') transTypeLabel = 'Exchange Upgrade';
      else if (tType === 'exchange_penalty') transTypeLabel = 'Exchange Penalty';
      else if (tType === 'downgrade_penalty') transTypeLabel = 'Downgrade Penalty';
      else if (tType === 'exchange_downgrade') transTypeLabel = 'Exchange Downgrade';
      else if (tType === 'exchange_lapsed') transTypeLabel = 'Exchange Lapsed';
      else if (tType === 'delayed_charges') transTypeLabel = 'Delayed Return Charges';
      else if (tType === 'cancellation_penalty') transTypeLabel = 'Cancellation Penalty';

      const detailRows = [
        ['Transaction Type', transTypeLabel],
        ['Category', (transaction.type || 'payment').charAt(0).toUpperCase() + (transaction.type || 'payment').slice(1)],
        ['Amount', `₹${parseFloat(transaction.amount).toFixed(2)}`],
        ['Payment Method', transaction.method || 'N/A'],
        ['Date', transaction.created_at ? new Date(transaction.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : 'N/A'],
        ['Recorded By', typeof transaction.recorded_by === 'string' ? transaction.recorded_by : 'N/A'],
      ];

      doc.fontSize(10);
      detailRows.forEach(([label, value]) => {
        doc.font(FONT_BOLD).text(`${label}:`, 70, currentY, { continued: false });
        doc.font(FONT_REGULAR).text(value, 220, currentY);
        currentY += 22;
      });

      // Notes
      if (transaction.notes) {
        currentY += 5;
        doc.font(FONT_BOLD).text('Notes:', 70, currentY);
        currentY += 18;
        doc.font(FONT_REGULAR).text(transaction.notes, 70, currentY, { width: 460 });
        currentY += doc.heightOfString(transaction.notes, { width: 460 }) + 10;
      }

      // Bottom divider
      currentY += 15;
      doc.moveTo(50, currentY).lineTo(545, currentY).stroke();

      // Footer
      currentY += 15;
      doc.fontSize(8).font(FONT_REGULAR)
        .fillColor('#666666')
        .text('This is a computer-generated receipt and does not require a signature.', 50, currentY, { align: 'center', width: 495 });

      currentY += 15;
      doc.text('NO CANCELLATION | NO EXCHANGE, NO REFUND', 50, currentY, { align: 'center', width: 495 });

      doc.end();

      stream.on('finish', () => resolve(outputPath));
      stream.on('error', reject);
    });
  }
}

module.exports = InvoiceGenerator;
