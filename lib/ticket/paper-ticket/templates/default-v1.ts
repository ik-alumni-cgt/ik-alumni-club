import { dashedLine, drawRect, drawText, gray, line } from "./draw";
import { fitSize, wrapText } from "./helpers";
import { fmtDate, fmtTime } from "../../labels";
import { mmToPt, type PaperTemplate } from "../types";

/**
 * 仮のレイアウト(default-v1)。横長 210 x 74 mm。左に文字、右に QR(50 mm 角)。
 * 見た目の確定後は、このファイルを置き換えるか、新しいテンプレートを足して、index.ts の既定を変える。
 */
const M = 28; // 左の余白
const QR = mmToPt(50);

export const defaultV1: PaperTemplate = {
  id: "default-v1",
  label: "標準(仮のレイアウト)",
  draw({ page, fonts, drawQr, width: W, height: H }, d) {
    const c = fonts.clean;
    const ink = gray(0.1);
    const sub = gray(0.4);

    // 外枠と、QR との区切り(切り取りの目安ではなく、見た目の区切り)
    drawRect(page, 6, 6, W - 12, H - 12, { border: gray(0.7), borderWidth: 0.75 });
    const qrX = W - 24 - QR;
    const sepX = qrX - 14;
    dashedLine(page, sepX, 18, sepX, H - 18, gray(0.65));

    // 左: 文字
    const textW = sepX - 16 - M;
    drawText(page, fonts.regular, c(d.eventName), M, H - 36, fitSize(fonts.regular, c(d.eventName), 10.5, 7, textW), { color: sub });
    const title = c(d.performanceTitle);
    const when = c(`${fmtDate(d.startsAt)}`);
    const times = c(`開場 ${fmtTime(d.doorsAt)}    開演 ${fmtTime(d.startsAt)}`);
    // 公演名は、1 行(15 pt まで縮める)。収まらないときは、14 pt で 2 行にし、日時を 1 行にまとめて、縦の余白を作る
    const single = fitSize(fonts.bold, title, 21, 15, textW);
    if (fonts.bold.widthOfTextAtSize(title, single) <= textW) {
      drawText(page, fonts.bold, title, M, H - 62, single, { color: ink });
      drawText(page, fonts.bold, when, M, H - 86, 13, { color: ink });
      drawText(page, fonts.regular, times, M, H - 104, 12, { color: ink });
      drawText(page, fonts.regular, c(d.venueName), M, H - 122, fitSize(fonts.regular, c(d.venueName), 11, 8, textW), { color: sub });
    } else {
      wrapText(fonts.bold, title, 14, textW, 2).forEach((t, i) => drawText(page, fonts.bold, t, M, H - 58 - i * 17, 14, { color: ink }));
      const whenW = fonts.bold.widthOfTextAtSize(when, 12);
      drawText(page, fonts.bold, when, M, H - 97, 12, { color: ink });
      drawText(page, fonts.regular, times, M + whenW + 14, H - 97, fitSize(fonts.regular, times, 11, 8, textW - whenW - 14), { color: ink });
      drawText(page, fonts.regular, c(d.venueName), M, H - 116, fitSize(fonts.regular, c(d.venueName), 10.5, 8, textW), { color: sub });
    }

    // 席の欄(薄い灰色の帯)。ラベルは、右端に、反転の札で表示する
    const panelH = 50;
    const panelY = 30;
    drawRect(page, M - 8, panelY, textW + 16, panelH, { fill: gray(0.94) });
    drawText(page, fonts.regular, "座席", M, panelY + panelH - 14, 8.5, { color: sub });
    let seatW = textW;
    if (d.labelName) {
      const lab = c(d.labelName);
      const ls = Math.min(14, fitSize(fonts.bold, lab, 14, 8, 90));
      const lw = fonts.bold.widthOfTextAtSize(lab, ls);
      const bw = lw + 20;
      const bx = M + textW - bw;
      drawRect(page, bx, panelY + 11, bw, 28, { fill: gray(0.15) });
      drawText(page, fonts.bold, lab, bx + 10, panelY + 11 + (28 - ls) / 2 + ls * 0.18, ls, { color: gray(1) });
      seatW = textW - bw - 10;
    }
    const seat = c(d.seatText);
    const ss = fitSize(fonts.bold, seat, 22, 12, seatW);
    drawText(page, fonts.bold, seat, M, panelY + 12, ss, { color: ink });

    drawText(page, fonts.regular, c("入場の際は、この QR コードを、受付でご提示ください。"), M, 15, 8, { color: sub });

    // 右: QR とチケット番号
    const qrY = (H - QR) / 2 + 8;
    drawQr(qrX, qrY, QR, d.cancelled ? 0.2 : 1);
    const no = `予約番号 ${d.ticketNumber}`;
    const nw = fonts.regular.widthOfTextAtSize(no, 9);
    drawText(page, fonts.regular, no, qrX + (QR - nw) / 2, 17, 9, { color: sub });

    if (d.cancelled) {
      line(page, 14, 14, W - 14, H - 14, { color: { r: 0.75, g: 0.1, b: 0.1 }, thickness: 3, opacity: 0.7 });
      const label = c("無効");
      drawText(page, fonts.bold, label, M + 60, H / 2 - 20, 56, { color: { r: 0.75, g: 0.1, b: 0.1 }, opacity: 0.6 });
    }
  },
};
