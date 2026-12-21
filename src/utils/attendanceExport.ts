import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { AttendanceEntryRecord, AttendanceSessionRecord } from '../types/classroom';

function formatStatusLabel(status: AttendanceEntryRecord['status']): string {
  switch (status) {
    case 'teacher_verified':
      return 'Verified by Lecturer';
    case 'manually_added':
      return 'Manually Added';
    case 'student_submitted':
    default:
      return 'Self-Submitted';
  }
}

function sanitizeExportBaseName(title: string, createdAt: number): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const datePart = new Date(createdAt).toISOString().slice(0, 10);
  return `olden-era-attendance-${clean || 'register'}-${datePart}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function exportAttendancePdf(session: AttendanceSessionRecord): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const exportedAtLabel = new Date().toLocaleString();
  const sessionDateLabel = new Date(session.createdAt).toLocaleString();

  // First-page header banner (Olden Era Burgundy & Antique Gold aesthetic)
  doc.setFillColor(92, 24, 34); // #5c1822 burgundy
  doc.rect(36, 34, pageWidth - 72, 62, 'F');
  doc.setDrawColor(196, 152, 68); // antique gold rule
  doc.setLineWidth(1.5);
  doc.line(36, 98, pageWidth - 36, 98);

  doc.setTextColor(246, 239, 224); // parchment cream
  doc.setFont('times', 'bold');
  doc.setFontSize(17);
  doc.text('OLDEN ERA · OFFICIAL ATTENDANCE REGISTER', 50, 58);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(232, 214, 178);
  doc.text(`1970-Classroom Digital Register · Room ${session.roomCode.toUpperCase()}`, 50, 77);

  // Session Metadata Summary Box
  doc.setFillColor(249, 245, 236);
  doc.setDrawColor(214, 198, 168);
  doc.setLineWidth(0.75);
  doc.roundedRect(36, 110, pageWidth - 72, 74, 4, 4, 'FD');

  doc.setTextColor(36, 26, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Course / Lecture:', 48, 130);
  doc.text('Classroom / Hall:', 48, 148);
  doc.text('Lecturer / Chair:', 48, 166);

  doc.setFont('helvetica', 'normal');
  doc.text(session.title.slice(0, 56), 145, 130);
  doc.text(session.classroomName.slice(0, 56), 145, 148);
  doc.text(session.lecturerName.slice(0, 56), 145, 166);

  doc.setFont('helvetica', 'bold');
  doc.text('Opened At:', 345, 130);
  doc.text('Register Status:', 345, 148);
  doc.text('Total Present:', 345, 166);

  doc.setFont('helvetica', 'normal');
  doc.text(sessionDateLabel, 430, 130);
  doc.text(session.status === 'open' ? 'Open for Sign-In' : 'Closed', 430, 148);
  doc.text(`${session.submissions.length} scholar(s)`, 430, 166);

  const rows = session.submissions.map((entry, idx) => [
    String(idx + 1),
    entry.fullName,
    String(entry.registrationNumber),
    new Date(entry.submittedAt).toLocaleTimeString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    formatStatusLabel(entry.status),
    entry.recordedBy,
  ]);

  if (rows.length === 0) {
    rows.push(['-', 'No attendance submissions recorded', '-', '-', '-', '-']);
  }

  autoTable(doc, {
    startY: 198,
    margin: { top: 68, right: 36, bottom: 72, left: 36 },
    showHead: 'everyPage',
    head: [['#', 'Full Name', 'Registration Number', 'Submitted Time', 'Status', 'Recorded By']],
    body: rows,
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 5.5,
      textColor: [34, 28, 25],
      lineColor: [216, 206, 188],
      lineWidth: 0.5,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [92, 24, 34],
      textColor: [246, 239, 224],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: [250, 247, 240],
    },
    columnStyles: {
      0: { cellWidth: 28, halign: 'center' },
      1: { cellWidth: 122 },
      2: { cellWidth: 102, font: 'courier', fontStyle: 'bold' },
      3: { cellWidth: 96 },
      4: { cellWidth: 92 },
      5: { cellWidth: 'auto' },
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        doc.setFont('times', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(92, 24, 34);
        doc.text(
          `OLDEN ERA · ${session.title.slice(0, 60)} (${session.roomCode.toUpperCase()})`,
          36,
          36,
        );
        doc.setDrawColor(196, 152, 68);
        doc.setLineWidth(0.75);
        doc.line(36, 44, pageWidth - 36, 44);
      }

      // Page footer on every page (page numbers updated in second pass below)
      doc.setDrawColor(216, 206, 188);
      doc.setLineWidth(0.5);
      doc.line(36, pageHeight - 48, pageWidth - 36, pageHeight - 48);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(105, 96, 86);
      doc.text(
        `Exported from Olden Era Digital Register · ${exportedAtLabel}`,
        36,
        pageHeight - 32,
      );
    },
  });

  // Verification & signature block after the table
  const lastTableY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 260;
  let blockY = lastTableY + 28;
  if (blockY + 90 > pageHeight - 60) {
    doc.addPage();
    blockY = 82;
  }

  doc.setDrawColor(196, 152, 68);
  doc.setLineWidth(0.8);
  doc.roundedRect(36, blockY, pageWidth - 72, 76, 4, 4, 'S');

  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(92, 24, 34);
  doc.text('LECTURER VERIFICATION & SIGN-OFF', 48, blockY + 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(58, 50, 44);
  doc.text(`Verified by: ${session.lecturerName}`, 48, blockY + 40);
  doc.text('Signature: ____________________________________', 240, blockY + 40);
  doc.text(`Date: ________________________`, 430, blockY + 40);

  doc.setFontSize(7.5);
  doc.setTextColor(115, 106, 96);
  doc.text(
    'Disclaimer: Registration numbers and timestamps reflect entries recorded via Olden Era classroom verification or authorized manual ledger edits.',
    48,
    blockY + 62,
  );

  // Stamp exact Page X of Y on all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(105, 96, 86);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - 36, pageHeight - 32, { align: 'right' });
  }

  const filename = `${sanitizeExportBaseName(session.title, session.createdAt)}.pdf`;
  doc.save(filename);
}

export async function exportAttendanceExcel(session: AttendanceSessionRecord): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Olden Era 1970-Classroom';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Attendance Register', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  // Title Banner
  sheet.mergeCells('A1:F1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'OLDEN ERA · OFFICIAL ATTENDANCE REGISTER';
  titleCell.font = { name: 'Georgia', size: 14, bold: true, color: { argb: 'FFF6EFE0' } };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF5C1822' },
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  // Session Metadata Rows
  const metaRows: [string, string, string, string][] = [
    ['Lecture Title:', session.title, 'Classroom:', session.classroomName],
    ['Lecturer:', session.lecturerName, 'Room Code:', session.roomCode.toUpperCase()],
    [
      'Opened At:',
      new Date(session.createdAt).toLocaleString(),
      'Register Status:',
      session.status === 'open' ? 'Open' : 'Closed',
    ],
    [
      'Exported At:',
      new Date().toLocaleString(),
      'Total Present:',
      `${session.submissions.length} scholar(s)`,
    ],
  ];

  metaRows.forEach((pair, idx) => {
    const rNum = idx + 2;
    const row = sheet.getRow(rNum);
    row.getCell(1).value = pair[0];
    row.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF4A1820' } };
    row.getCell(2).value = pair[1];
    row.getCell(2).font = { size: 10 };
    row.getCell(4).value = pair[2];
    row.getCell(4).font = { bold: true, size: 10, color: { argb: 'FF4A1820' } };
    row.getCell(5).value = pair[3];
    row.getCell(5).font = { size: 10 };
    row.height = 19;
  });

  // Column Header Row (Row 6)
  const headerRow = sheet.getRow(6);
  headerRow.values = [
    '#',
    'Full Name',
    'Registration Number',
    'Submitted Timestamp',
    'Verification Status',
    'Recorded By',
  ];
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFF6EFE0' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF5C1822' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFC49844' } },
      bottom: { style: 'medium', color: { argb: 'FFC49844' } },
      left: { style: 'thin', color: { argb: 'FF7A323D' } },
      right: { style: 'thin', color: { argb: 'FF7A323D' } },
    };
  });

  // Set strict column widths + text format on column C (Registration Number)
  sheet.columns = [
    { key: 'index', width: 8 },
    { key: 'fullName', width: 28 },
    { key: 'registrationNumber', width: 24, style: { numFmt: '@' } },
    { key: 'submittedAt', width: 24 },
    { key: 'status', width: 22 },
    { key: 'recordedBy', width: 24 },
  ];

  session.submissions.forEach((entry, idx) => {
    const row = sheet.addRow([
      idx + 1,
      entry.fullName,
      String(entry.registrationNumber),
      new Date(entry.submittedAt).toLocaleString(),
      formatStatusLabel(entry.status),
      entry.recordedBy,
    ]);
    row.height = 20;

    // Preserve leading zeros and alphanumeric codes strictly as text
    const regCell = row.getCell(3);
    regCell.value = String(entry.registrationNumber);
    regCell.numFmt = '@';
    regCell.font = { name: 'Consolas', size: 10.5, bold: true };

    const isAlt = idx % 2 === 1;
    row.eachCell((cell) => {
      if (isAlt) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFAF7F0' },
        };
      }
      cell.alignment = { vertical: 'middle', horizontal: cell === row.getCell(1) ? 'center' : 'left' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD8CEBC' } },
        bottom: { style: 'thin', color: { argb: 'FFD8CEBC' } },
        left: { style: 'thin', color: { argb: 'FFD8CEBC' } },
        right: { style: 'thin', color: { argb: 'FFD8CEBC' } },
      };
    });
  });

  // Summary Total Row
  const summaryRow = sheet.addRow([
    '',
    'Total Verified / Recorded Scholars',
    String(session.submissions.length),
    '',
    '',
    `Exported ${new Date().toLocaleDateString()}`,
  ]);
  summaryRow.height = 22;
  summaryRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10.5, color: { argb: 'FF4A1820' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2E9D6' },
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFC49844' } },
      bottom: { style: 'medium', color: { argb: 'FFC49844' } },
    };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = `${sanitizeExportBaseName(session.title, session.createdAt)}.xlsx`;
  triggerBlobDownload(blob, filename);
}
