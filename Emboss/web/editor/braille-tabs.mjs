// The Braille View / Monarch / DotPad tab strip and the two emulator previews (canvas drawing of the Monarch 96x40 grid / 32x10 text view and
// the DotPad 60x40 plus 20-cell line), moved out of editor.mjs unchanged (R33 step 4, Paul's decision D-R7, 13 Nov 2026).
// Private state: currentBrailleTab, dotpadInvertDisplay, monarchInvertDisplay. Nothing else in editor.mjs writes them (the DotPad F3 button
// goes through toggleDotpadInvert(); the current tab is read through getCurrentBrailleTab()).
// createBrailleTabs() is handed:
//   getSettings                                  the CURRENT `settings` (editor.mjs reassigns it, so it is a getter)
//   getLastTrace, getActiveWordHighlight,        the CURRENT trace, highlighted word, caret line/cell and last linked block (all reassigned `let`s
//   getActiveCaretLine, getActiveCaretCol,       in editor.mjs, so getters)
//   getLastLinkedBlock
//   markProgrammaticScroll                       sets editor.mjs's `programmaticScrollUntil` to now + 1000 ms (a write, so a function)
//   cancelScrollSync, syncBrailleToEditor        the scroll-sync helpers (function declarations, hoisted)
//   hardwareEnabled, t                           the hardware switch and the text helper
// createBrailleTabs is called once, early in editor.mjs (before the render code, which does `typeof drawMonarchEmulator` checks: that would throw
// in the temporal dead zone if the instance came later). It returns drawMonarchEmulator, drawDotPadEmulator, switchBrailleTab,
// updateBrailleTabsVisibility, getCurrentBrailleTab and toggleDotpadInvert. The click handlers stay in editor.mjs.
import { tactileDisplay, charToDotMask } from '/format/tactile-display.mjs';
import { graphicsGrid } from '/format/devices.mjs';

const $id = (id) => document.getElementById(id);

export function createBrailleTabs({ getSettings, getLastTrace, getActiveWordHighlight, getActiveCaretLine, getActiveCaretCol, getLastLinkedBlock, markProgrammaticScroll, cancelScrollSync, syncBrailleToEditor, hardwareEnabled, t }) {
  let currentBrailleTab = 'braille';
  let dotpadInvertDisplay = false;
  let monarchInvertDisplay = false;

  function drawMonarchCanvas(canvas, activeFrame) {
    if (!canvas || !activeFrame) return 0;
    const ctx = canvas.getContext('2d');
    const width = canvas.width || 680;
    const height = canvas.height || 260;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, width, height);

    const isGraphic = Boolean(activeFrame.isGraphic && activeFrame.graphicMatrix);
    const startLine = activeFrame.startLine || 0;
    let raisedCount = 0;

    if (isGraphic) {
      // Continuous 96x40 Tactile Pin Grid for Graphics Mode: the Monarch's real 3,840 equidistant pins (format/devices.mjs, R24)
      const monarchGrid = graphicsGrid('monarch');
      const cols = monarchGrid.across; // 96
      const rows = monarchGrid.down;   // 40
      const matrixCols = cols / 2;     // the graphic is packed 2 x 4 pins to a byte: 48 bytes a row
      const marginX = 14;
      const marginY = 12;
      const gridW = width - (marginX * 2);
      const gridH = height - (marginY * 2);
      const stepX = gridW / (cols - 1);
      const stepY = gridH / (rows - 1);
      const matrix = activeFrame.graphicMatrix;

      for (let r = 0; r < rows; r++) {
        const cellRow = Math.floor(r / 4); // 0..9
        const bitInCell = r % 4;           // 0..3

        for (let c = 0; c < cols; c++) {
          const cellCol = Math.floor(c / 2); // 0..47
          const isRightCol = (c % 2) === 1;
          const cellIdx = (cellRow * matrixCols) + cellCol;
          let isRaised = false;

          if (matrix && cellIdx < matrix.length) {
            const mask = matrix[cellIdx];
            const bit = isRightCol
              ? (bitInCell === 0 ? 0x08 : (bitInCell === 1 ? 0x10 : (bitInCell === 2 ? 0x20 : 0x80)))
              : (bitInCell === 0 ? 0x01 : (bitInCell === 1 ? 0x02 : (bitInCell === 2 ? 0x04 : 0x40)));
            isRaised = Boolean(mask & bit);
          }

          if (monarchInvertDisplay) isRaised = !isRaised;

          const px = marginX + (c * stepX);
          const py = marginY + (r * stepY);

          if (isRaised) {
            raisedCount++;
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = '#e9f2fc';
            ctx.shadowColor = '#2a7de1';
            ctx.shadowBlur = 4;
            ctx.fill();
            ctx.shadowBlur = 0;
          } else {
            ctx.beginPath();
            ctx.arc(px, py, 1.2, 0, Math.PI * 2);
            ctx.fillStyle = '#30363d';
            ctx.fill();
          }
        }
      }
    } else {
      // Discrete 32 cells x 10 lines Braille Mode with inter-cell gaps and word highlighting
      const numCols = 32;
      const numLines = 10;
      const bRows = 4;
      const marginX = 14;
      const marginY = 12;
      const gridW = width - (marginX * 2);
      const gridH = height - (marginY * 2);

      const cellStepX = gridW / numCols;
      const lineStepY = gridH / numLines;
      const dotStepX = (cellStepX * 0.44) / 1;
      const dotStepY = (lineStepY * 0.65) / (bRows - 1);

      // Pre-calculate highlighted cells per line (0..9) directly from trace & activeWordHighlight
      const lineHighlightCols = [];
      for (let lr = 0; lr < numLines; lr++) {
        const docLine = startLine + lr;
        const hlCols = new Set();
        const rBlock = getLastTrace()?.rows ? getLastTrace().rows[docLine] : null;
        const rCells = getLastTrace()?.rowCells ? getLastTrace().rowCells[docLine] : null;
        if (getActiveWordHighlight() && rBlock === getActiveWordHighlight().block && rCells) {
          const { unit, s, e } = getActiveWordHighlight();
          for (let ci = 0; ci < rCells.length; ci++) {
            const src = rCells[ci];
            if (src && Number(src.u) === unit && src.c >= s && src.c < e) {
              hlCols.add(ci);
            }
          }
        }
        lineHighlightCols.push(hlCols);

        for (const colIdx of hlCols) {
          if (colIdx >= 0 && colIdx < numCols) {
            const px0 = marginX + (colIdx * cellStepX) + 1;
            const bw = cellStepX - 2;
            const py0 = marginY + (lr * lineStepY) + 1;
            const bh = lineStepY - 2;
            ctx.fillStyle = 'rgba(252, 237, 191, 0.24)';
            ctx.strokeStyle = '#f5b800';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(px0, py0, bw, bh, 3);
            else ctx.rect(px0, py0, bw, bh);
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      for (let lr = 0; lr < numLines; lr++) {
        const hlSet = lineHighlightCols[lr];
        const rowBytes = activeFrame.viewportLines ? activeFrame.viewportLines[lr] : null;
        const textRow = activeFrame.textRows ? activeFrame.textRows[lr] : null;
        const docLine = startLine + lr;

        for (let cIdx = 0; cIdx < numCols; cIdx++) {
          let mask = 0;
          if (rowBytes && rowBytes[cIdx] != null) {
            mask = rowBytes[cIdx];
          } else if (textRow && cIdx < textRow.length) {
            const char = textRow[cIdx];
            mask = (typeof char === 'number') ? char : charToDotMask(char);
          }

          const isCellHighlighted = hlSet && hlSet.has(cIdx);
          const cellLeftX = marginX + (cIdx * cellStepX) + (cellStepX * 0.28);
          const cellTopY = marginY + (lr * lineStepY) + (lineStepY * 0.16);

          for (let br = 0; br < bRows; br++) {
            for (let col = 0; col < 2; col++) {
              const isRight = (col === 1);
              const bit = isRight
                ? (br === 0 ? 0x08 : (br === 1 ? 0x10 : (br === 2 ? 0x20 : 0x80)))
                : (br === 0 ? 0x01 : (br === 1 ? 0x02 : (br === 2 ? 0x04 : 0x40)));
              let isRaised = Boolean(mask & bit);

              if (docLine === getActiveCaretLine() && cIdx === getActiveCaretCol() && br === 3) {
                isRaised = true;
              }

              if (monarchInvertDisplay) isRaised = !isRaised;

              const px = cellLeftX + (col * dotStepX);
              const py = cellTopY + (br * dotStepY);

              if (isRaised) {
                raisedCount++;
                ctx.beginPath();
                ctx.arc(px, py, 2.2, 0, Math.PI * 2);
                const pinColor = isCellHighlighted ? '#fcedbf' : '#e9f2fc';
                const shadowColor = isCellHighlighted ? '#f5b800' : '#e9f2fc';
                ctx.fillStyle = pinColor;
                ctx.shadowColor = shadowColor;
                ctx.shadowBlur = 3;
                ctx.fill();
                ctx.shadowBlur = 0;
              } else {
                ctx.beginPath();
                ctx.arc(px, py, 1.1, 0, Math.PI * 2);
                ctx.fillStyle = isCellHighlighted ? '#5c4415' : '#30363d';
                ctx.fill();
              }
            }
          }
        }
      }
    }

    return raisedCount;
  }

  function drawMonarchEmulator(activeFrame) {
    if (!activeFrame && typeof tactileDisplay !== 'undefined') activeFrame = tactileDisplay.getMonarchActiveFrame();
    if (!activeFrame) return;

    drawMonarchCanvas($id('monarchPanelCanvas'), activeFrame);

    const startLine = activeFrame.startLine || 0;
    const endLine = Math.min(activeFrame.totalLines || 1, startLine + 10);
    const subtitle = t('app.panels.monarch_subtitle', { from: startLine + 1, to: endLine, lines: activeFrame.totalLines || 1, page: activeFrame.pageNumber || 1, pages: activeFrame.totalPages || 1 });

    if ($id('monarchPanelSubtitle')) $id('monarchPanelSubtitle').textContent = subtitle;
  }

  function drawDotPadUpperCanvas(canvas, activeFrame) {
    if (!canvas || !activeFrame) return 0;
    const ctx = canvas.getContext('2d');
    const width = canvas.width || 520;
    const height = canvas.height || 340;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, width, height);

    const isGraphic = activeFrame.isGraphic && activeFrame.graphicMatrix;
    const matrix = activeFrame.graphicMatrix;

    const cols = 60;
    const rows = 40;
    const marginX = 16;
    const marginY = 14;
    const gridW = width - (marginX * 2);
    const gridH = height - (marginY * 2);
    const stepX = gridW / (cols - 1);
    const stepY = gridH / (rows - 1);

    const startLine = activeFrame.startLine || 0;

    // Pre-calculate highlighted cells per line (0..9) directly from trace & activeWordHighlight
    const lineHighlightCols = [];
    if (!isGraphic) {
      for (let lr = 0; lr < 10; lr++) {
        const docLine = startLine + lr;
        const hlCols = new Set();
        const rBlock = getLastTrace()?.rows ? getLastTrace().rows[docLine] : null;
        const rCells = getLastTrace()?.rowCells ? getLastTrace().rowCells[docLine] : null;
        if (getActiveWordHighlight() && rBlock === getActiveWordHighlight().block && rCells) {
          const { unit, s, e } = getActiveWordHighlight();
          for (let ci = 0; ci < rCells.length; ci++) {
            const src = rCells[ci];
            if (src && Number(src.u) === unit && src.c >= s && src.c < e) {
              hlCols.add(ci);
            }
          }
        }
        lineHighlightCols.push(hlCols);

        // Draw bounding boxes behind highlighted cells
        for (const colIdx of hlCols) {
          if (colIdx >= 0 && colIdx < 20) {
            const px0 = marginX + ((colIdx * 3) * stepX) - 4;
            const bw = (1 * stepX) + 8;
            const py0 = marginY + ((lr * 4) * stepY) - 4;
            const bh = (3 * stepY) + 8;
            ctx.fillStyle = 'rgba(252, 237, 191, 0.24)';
            ctx.strokeStyle = '#f5b800';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(px0, py0, bw, bh, 4);
            else ctx.rect(px0, py0, bw, bh);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    }

    let raisedCount = 0;

    for (let r = 0; r < rows; r++) {
      const cellRow = Math.floor(r / 4); // 0..9
      const bitInCell = r % 4;           // 0..3
      const hlSet = lineHighlightCols[cellRow];

      for (let c = 0; c < cols; c++) {
        let isRaised = false;
        let isCellHighlighted = false;

        if (isGraphic && matrix) {
          // Continuous 60x40 tactile graphics matrix (300 cells x 8 bits = 2400 pixels)
          const cellCol = Math.floor(c / 2); // 0..29
          const isRightCol = (c % 2) === 1;
          const cellIdx = (cellRow * 30) + cellCol;
          if (cellIdx < matrix.length) {
            const mask = matrix[cellIdx];
            const bit = isRightCol
              ? (bitInCell === 0 ? 0x08 : (bitInCell === 1 ? 0x10 : (bitInCell === 2 ? 0x20 : 0x80)))
              : (bitInCell === 0 ? 0x01 : (bitInCell === 1 ? 0x02 : (bitInCell === 2 ? 0x04 : 0x40)));
            isRaised = Boolean(mask & bit);
          }
        } else if (!isGraphic) {
          // Text Stream: 20 cells per line with 1-pin blank column separator (2 pins cell + 1 pin gap = 3 pins/cell)
          const cellCol = Math.floor(c / 3); // 0..19
          const colInCell = c % 3;           // 0 = left col, 1 = right col, 2 = blank separator

          if (colInCell < 2 && cellCol < 20) {
            const rowBytes = activeFrame.viewportLines ? activeFrame.viewportLines[cellRow] : null;
            const mask = rowBytes ? rowBytes[cellCol] : 0;
            const bit = (colInCell === 1)
              ? (bitInCell === 0 ? 0x08 : (bitInCell === 1 ? 0x10 : (bitInCell === 2 ? 0x20 : 0x80)))
              : (bitInCell === 0 ? 0x01 : (bitInCell === 1 ? 0x02 : (bitInCell === 2 ? 0x04 : 0x40)));
            isRaised = Boolean(mask & bit);
            if (hlSet && hlSet.has(cellCol)) {
              isCellHighlighted = true;
            }
            // Caret Dots: On the active cell, raise both Dot 7 and Dot 8 (4th row baseline pins)
            const docLine = startLine + cellRow;
            if (docLine === getActiveCaretLine() && cellCol === getActiveCaretCol() && bitInCell === 3) {
              isRaised = true;
            }
          }
        }

        if (dotpadInvertDisplay) isRaised = !isRaised;

        const px = marginX + (c * stepX);
        const py = marginY + (r * stepY);

        if (isRaised) {
          raisedCount++;
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          const pinColor = isCellHighlighted ? '#fcedbf' : '#e9f2fc';
          const shadowColor = isCellHighlighted ? '#f5b800' : '#e9f2fc';
          ctx.fillStyle = pinColor;
          ctx.shadowColor = shadowColor;
          ctx.shadowBlur = 4;
          ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          ctx.beginPath();
          ctx.arc(px, py, 1.2, 0, Math.PI * 2);
          ctx.fillStyle = isCellHighlighted ? '#5c4415' : '#30363d';
          ctx.fill();
        }
      }
    }

    return raisedCount;
  }

  function drawDotPadTextCanvas(canvas, activeFrame) {
    if (!canvas || !activeFrame) return 0;
    const ctx = canvas.getContext('2d');
    const width = canvas.width || 520;
    const height = canvas.height || 70;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, width, height);

    const brailleLine = activeFrame.brailleLine || '';
    const numCells = 20;
    const bRows = 4;
    const cols = 60;
    const marginX = 16;
    const gridW = width - (marginX * 2);
    const stepX = gridW / (cols - 1);
    const stepY = 8.0;
    const cellHeight = (bRows - 1) * stepY;
    const marginY = (height - cellHeight) / 2;

    const activeLine = (typeof activeFrame.activeLine === 'number') ? activeFrame.activeLine : (activeFrame.startLine || 0);
    const hlCols = new Set();
    const rBlock = getLastTrace()?.rows ? getLastTrace().rows[activeLine] : null;
    const rCells = getLastTrace()?.rowCells ? getLastTrace().rowCells[activeLine] : null;
    if (getActiveWordHighlight() && rBlock === getActiveWordHighlight().block && rCells) {
      const { unit, s, e } = getActiveWordHighlight();
      for (let ci = 0; ci < rCells.length; ci++) {
        const src = rCells[ci];
        if (src && Number(src.u) === unit && src.c >= s && src.c < e) {
          hlCols.add(ci);
        }
      }
    }

    if (hlCols.size > 0) {
      for (const colIdx of hlCols) {
        if (colIdx >= 0 && colIdx < numCells) {
          const px0 = marginX + ((colIdx * 3) * stepX) - 4;
          const bw = (1 * stepX) + 8;
          const py0 = marginY - 4;
          const bh = cellHeight + 8;
          ctx.fillStyle = 'rgba(252, 237, 191, 0.24)';
          ctx.strokeStyle = '#f5b800';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(px0, py0, bw, bh, 4);
          else ctx.rect(px0, py0, bw, bh);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    let raisedCount = 0;

    for (let cIdx = 0; cIdx < numCells; cIdx++) {
      const char = brailleLine[cIdx] || ' ';
      const mask = (typeof char === 'number') ? char : charToDotMask(char);
      const isCellHighlighted = hlCols.has(cIdx);
      const cellLeftX = marginX + (cIdx * 3 * stepX);

      for (let br = 0; br < bRows; br++) {
        for (let col = 0; col < 2; col++) {
          const isRight = (col === 1);
          const bit = isRight
            ? (br === 0 ? 0x08 : (br === 1 ? 0x10 : (br === 2 ? 0x20 : 0x80)))
            : (br === 0 ? 0x01 : (br === 1 ? 0x02 : (br === 2 ? 0x04 : 0x40)));
          let isRaised = Boolean(mask & bit);
          // Caret Dots: On the active cell, raise both Dot 7 and Dot 8 (4th row baseline pins)
          if (activeLine === getActiveCaretLine() && cIdx === getActiveCaretCol() && br === 3) {
            isRaised = true;
          }
          if (dotpadInvertDisplay) isRaised = !isRaised;

          const px = cellLeftX + (col * stepX);
          const py = marginY + (br * stepY);

          if (isRaised) {
            raisedCount++;
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            const pinColor = isCellHighlighted ? '#fcedbf' : '#e9f2fc';
            const shadowColor = isCellHighlighted ? '#f5b800' : '#e9f2fc';
            ctx.fillStyle = pinColor;
            ctx.shadowColor = shadowColor;
            ctx.shadowBlur = 4;
            ctx.fill();
            ctx.shadowBlur = 0;
          } else {
            ctx.beginPath();
            ctx.arc(px, py, 1.2, 0, Math.PI * 2);
            ctx.fillStyle = isCellHighlighted ? '#5c4415' : '#30363d';
            ctx.fill();
          }
        }
      }
    }

    return raisedCount;
  }

  function drawDotPadEmulator(activeFrame) {
    if (!activeFrame && typeof tactileDisplay !== 'undefined') activeFrame = tactileDisplay.getDotPadActiveFrame();
    if (!activeFrame) return;

    drawDotPadUpperCanvas($id('dotpadPanelCanvas'), activeFrame);
    drawDotPadTextCanvas($id('dotpadTextCanvas'), activeFrame);

    const isGraphic = activeFrame.isGraphic && activeFrame.graphicMatrix;
    const typeLabel = isGraphic ? t('app.panels.tactile_graphic') : t('app.panels.text_stream');
    const subtitle = t('app.panels.dotpad_subtitle', { page: activeFrame.pageNumber || 1, pages: activeFrame.totalPages || 1, type: typeLabel });

    if ($id('dotpadPanelSubtitle')) $id('dotpadPanelSubtitle').textContent = subtitle;
  }

  function switchBrailleTab(tab) {
    currentBrailleTab = tab;
    markProgrammaticScroll();
    cancelScrollSync();
    const tabViewBraille = $id('tabViewBraille');
    const tabViewDotPad = $id('tabViewDotPad');
    const tabViewMonarch = $id('tabViewMonarch');
    const braillePane = $id('braille');
    const dotpadPanel = $id('dotpadPanel');
    const monarchPanel = $id('monarchPanel');

    tabViewBraille?.classList.remove('active');
    tabViewBraille?.setAttribute('aria-selected', 'false');
    tabViewDotPad?.classList.remove('active');
    tabViewDotPad?.setAttribute('aria-selected', 'false');
    tabViewMonarch?.classList.remove('active');
    tabViewMonarch?.setAttribute('aria-selected', 'false');

    if (tab === 'monarch') {
      if (typeof tactileDisplay !== 'undefined' && tactileDisplay.setDeviceProfile) {
        tactileDisplay.setDeviceProfile('monarch');
      }
      tabViewMonarch?.classList.add('active');
      tabViewMonarch?.setAttribute('aria-selected', 'true');
      if (braillePane) {
        braillePane._savedScrollTop = braillePane.scrollTop;
        braillePane.style.display = 'none';
      }
      if (dotpadPanel) dotpadPanel.style.display = 'none';
      if (monarchPanel) {
        monarchPanel.style.display = 'flex';
        drawMonarchEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getMonarchActiveFrame() : null);
      }
    } else if (tab === 'dotpad') {
      if (typeof tactileDisplay !== 'undefined' && tactileDisplay.setDeviceProfile) {
        tactileDisplay.setDeviceProfile('dotpad');
      }
      tabViewDotPad?.classList.add('active');
      tabViewDotPad?.setAttribute('aria-selected', 'true');
      if (braillePane) {
        braillePane._savedScrollTop = braillePane.scrollTop;
        braillePane.style.display = 'none';
      }
      if (monarchPanel) monarchPanel.style.display = 'none';
      if (dotpadPanel) {
        dotpadPanel.style.display = 'flex';
        drawDotPadEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getDotPadActiveFrame() : null);
      }
    } else {
      tabViewBraille?.classList.add('active');
      tabViewBraille?.setAttribute('aria-selected', 'true');
      if (dotpadPanel) dotpadPanel.style.display = 'none';
      if (monarchPanel) monarchPanel.style.display = 'none';
      if (braillePane) {
        braillePane.style.display = 'block';
        if (getActiveWordHighlight() && getActiveCaretLine() >= 0) {
          if (braillePane._virtualBraille?.isVirtualized()) {
            braillePane._virtualBraille.scrollToRow(getActiveCaretLine());
          }
        } else if (typeof braillePane._savedScrollTop === 'number') {
          braillePane.scrollTop = braillePane._savedScrollTop;
        } else if (getLastLinkedBlock() != null) {
          if (braillePane._virtualBraille?.isVirtualized()) {
            braillePane._virtualBraille.scrollToBlock(getLastLinkedBlock(), 0);
          }
        } else {
          syncBrailleToEditor();
        }
        if (braillePane._virtualBraille?.isVirtualized()) {
          braillePane._virtualBraille.refresh();
        }
      }
    }
  }

  function updateBrailleTabsVisibility(autoSwitch = false) {
    // One Emboss (Paul, 4 Nov 2026, P-J / P-N): the Monarch or DotPad emulator tab shows beside the braille for everyone whose template is "Made for" that device
    // (not only transcribers). A live connection (put aside, P-M) would show it too.
    const madeForVal = $id('set-madeFor')?.value || getSettings().madeFor;
    const isConn = hardwareEnabled() && (typeof tactileDisplay !== 'undefined') && tactileDisplay.isConnected && tactileDisplay.isConnected();
    const isDotPad = (madeForVal === 'dotpad') || (getSettings().madeFor === 'dotpad') || (isConn && tactileDisplay.deviceProfile?.id === 'dotpad');
    const isMonarch = (madeForVal === 'monarch') || (getSettings().madeFor === 'monarch') || (isConn && tactileDisplay.deviceProfile?.id === 'monarch');

    const tabViewDotPad = $id('tabViewDotPad');
    if (tabViewDotPad) {
      tabViewDotPad.style.display = isDotPad ? 'inline-flex' : 'none';
    }
    const tabViewMonarch = $id('tabViewMonarch');
    if (tabViewMonarch) {
      tabViewMonarch.style.display = isMonarch ? 'inline-flex' : 'none';
    }
    // Tabs only when there is more than one view; otherwise a plain label (Paul, 25 Sep).
    const tabs = document.querySelector('.braille-view-tabs');
    const solo = $id('brailleSoloLabel');
    if (tabs) tabs.hidden = !(isDotPad || isMonarch);
    if (solo) solo.hidden = isDotPad || isMonarch;

    if (autoSwitch) {
      if (isMonarch) {
        switchBrailleTab('monarch');
      } else if (isDotPad) {
        switchBrailleTab('dotpad');
      } else {
        switchBrailleTab('braille');
      }
    } else if (!isMonarch && currentBrailleTab === 'monarch') {
      switchBrailleTab('braille');
    } else if (!isDotPad && currentBrailleTab === 'dotpad') {
      switchBrailleTab('braille');
    }
  }

  const getCurrentBrailleTab = () => currentBrailleTab;
  const toggleDotpadInvert = () => { dotpadInvertDisplay = !dotpadInvertDisplay; };
  return { drawMonarchEmulator, drawDotPadEmulator, switchBrailleTab, updateBrailleTabsVisibility, getCurrentBrailleTab, toggleDotpadInvert };
}
