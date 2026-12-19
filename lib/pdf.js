const PDFDocument = require('pdfkit');
async function buildInvoicePdfBuffer(invoice, client, settings, db) {
  const logo = settings.firmLogoFile && (await db.file('logo'));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 0, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const navy = '#21192B',
      accent = '#b8860b',
      muted = '#6b7280',
      border = '#e2e6ed';
    const pageW = doc.page.width;
    const marginX = 50;

    doc.rect(0, 0, pageW, 110).fill(navy);
    let logoDrawn = false;

    if (logo) {
      try {
        doc.image(logo, marginX, 24, { fit: [62, 62] });
        logoDrawn = true;
      } catch {
        /* Keep the firm name on the header. */
      }
    }
    const textX = logoDrawn ? marginX + 74 : marginX;
    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(settings.firmName || 'Practice', textX, 30);
    doc.font('Helvetica').fontSize(9).fillColor('#cbd5e1');
    const headerLine2 = [settings.firmAddress].filter(Boolean).join(' ');
    if (headerLine2) doc.text(headerLine2, textX, 54, { width: pageW - textX - marginX });
    const idLine = [
      settings.firmPAN ? `PAN ${settings.firmPAN}` : '',
      settings.firmGSTIN ? `GSTIN ${settings.firmGSTIN}` : '',
    ]
      .filter(Boolean)
      .join('   ·   ');
    if (idLine) doc.text(idLine, textX, 70);

    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(invoice.status === 'Draft' ? 'DRAFT' : 'INVOICE', pageW - marginX - 200, 30, {
        width: 200,
        align: 'right',
      });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#e2e8f0')
      .text(`Invoice No: ${invoice.invoiceNumber}`, pageW - marginX - 200, 58, { width: 200, align: 'right' })
      .text(`Date: ${invoice.date}`, pageW - marginX - 200, 72, { width: 200, align: 'right' });
    if (invoice.dueDate)
      doc.text(`Due: ${invoice.dueDate}`, pageW - marginX - 200, 86, { width: 200, align: 'right' });

    let y = 140;
    doc.roundedRect(marginX, y, pageW - marginX * 2, 88, 4).fillAndStroke('#f6f7fa', border);
    doc
      .fillColor(muted)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('BILL TO', marginX + 16, y + 14);
    doc
      .fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(12.5)
      .text(client?.name || invoice.clientName || '', marginX + 16, y + 28);
    doc.font('Helvetica').fontSize(9.5).fillColor('#374151');
    let detailY = y + 46;
    if (invoice.organisation) {
      doc.text(`Organisation: ${invoice.organisation}`, marginX + 16, detailY);
      detailY += 13;
    }
    if (client?.address) {
      doc.text(client.address, marginX + 16, detailY, { width: 280 });
    }
    const rightColX = marginX + 320;
    let rightY = y + 28;
    if (client?.gstin) {
      doc.text(`GSTIN: ${client.gstin}`, rightColX, rightY);
      rightY += 14;
    }
    if (client?.pan) {
      doc.text(`PAN: ${client.pan}`, rightColX, rightY);
      rightY += 14;
    }

    y += 108;
    const col = {
      desc: marginX,
      qty: pageW - marginX - 230,
      rate: pageW - marginX - 165,
      amount: pageW - marginX - 85,
    };
    doc.rect(marginX, y, pageW - marginX * 2, 24).fill(navy);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9.5);
    doc.text('DESCRIPTION', col.desc + 10, y + 8);
    doc.text('QTY', col.qty, y + 8, { width: 50, align: 'right' });
    doc.text('RATE (INR)', col.rate, y + 8, { width: 65, align: 'right' });
    doc.text('AMOUNT (INR)', col.amount, y + 8, { width: 85, align: 'right' });
    y += 24;

    doc.font('Helvetica').fontSize(9.5).fillColor('#1f2937');
    (invoice.items || []).forEach((it, idx) => {
      const amount = Number(it.qty || 1) * Number(it.rate || 0);
      const rowH = Math.max(22, doc.heightOfString(it.description, { width: col.qty - col.desc - 16 }) + 12);
      if (y + rowH > 745) {
        doc.addPage();
        y = 55;
      }
      if (idx % 2 === 1)
        doc
          .rect(marginX, y, pageW - marginX * 2, rowH)
          .fill('#f9fafb')
          .fillColor('#1f2937');
      doc.text(it.description || '', col.desc + 10, y + 6, { width: col.qty - col.desc - 16 });
      doc.text(String(it.qty || 1), col.qty, y + 6, { width: 50, align: 'right' });
      doc.text(Number(it.rate || 0).toFixed(2), col.rate, y + 6, { width: 65, align: 'right' });
      doc.text(amount.toFixed(2), col.amount, y + 6, { width: 85, align: 'right' });
      y += rowH;
    });
    doc
      .moveTo(marginX, y)
      .lineTo(pageW - marginX, y)
      .strokeColor(border)
      .stroke();

    if (y > 525) {
      doc.addPage();
      y = 50;
    }
    y += 14;
    const totalsX = pageW - marginX - 220;
    const totalsRow = (label, value, opts = {}) => {
      doc
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(opts.bold ? 11 : 9.5)
        .fillColor(opts.bold ? navy : '#374151');
      doc.text(label, totalsX, y, { width: 130 });
      doc.text(value, totalsX + 130, y, { width: 90, align: 'right' });
      y += opts.bold ? 20 : 16;
    };

    // Parse floats properly just in case Postgres returns strings
    const sub = parseFloat(invoice.subtotal);
    const tot = parseFloat(invoice.total);
    const pd = parseFloat(invoice.amountPaid);

    totalsRow('Subtotal', sub.toFixed(2));
    if (parseFloat(invoice.igst) > 0) totalsRow('IGST', parseFloat(invoice.igst).toFixed(2));
    else {
      totalsRow('CGST', parseFloat(invoice.cgst).toFixed(2));
      totalsRow('SGST', parseFloat(invoice.sgst).toFixed(2));
    }
    doc
      .moveTo(totalsX, y)
      .lineTo(pageW - marginX, y)
      .strokeColor(border)
      .stroke();
    y += 6;
    totalsRow('Total Due', `Rs. ${tot.toFixed(2)}`, { bold: true });
    if (pd > 0) {
      totalsRow('Amount Paid', pd.toFixed(2));
      totalsRow('Balance', `Rs. ${Math.max(0, tot - pd).toFixed(2)}`, { bold: true });
    }

    if (invoice.notes) {
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor(muted)
        .text('NOTES', marginX, y + 20);
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#374151')
        .text(invoice.notes, marginX, y + 34, { width: pageW - marginX * 2 });
    }

    if (doc.y > 745) doc.addPage();
    const footerY = doc.page.height - 60;
    doc
      .moveTo(marginX, footerY)
      .lineTo(pageW - marginX, footerY)
      .strokeColor(border)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(muted)
      .text(
        `${settings.firmName || ''}${settings.firmEmail ? ' · ' + settings.firmEmail : ''}${settings.firmPhone ? ' · ' + settings.firmPhone : ''}`,
        marginX,
        footerY + 10,
        { width: pageW - marginX * 2, align: 'center' },
      )
      .text('This is a computer-generated invoice.', marginX, footerY + 24, {
        width: pageW - marginX * 2,
        align: 'center',
      });

    doc.end();
  });
}

module.exports.pdf = async (db, i) =>
  buildInvoicePdfBuffer(i, await db.get('clients', i.clientId), await db.get('settings', 'firm'), db);
