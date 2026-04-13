document.addEventListener('DOMContentLoaded', () => {
  const board = document.getElementById('board');
  const parseButton = document.getElementById('parse-wordle');
  const possibleCount = document.getElementById('possible-count');
  const hintsSection = document.getElementById('top-hints');
  const statusMsg = document.getElementById('status-msg');
  let currentRow = 0;
  let topHints = [];

  const API_BASE = 'https://yianhe.pythonanywhere.com/get-hint-multi';
  const API_TIMEOUT_MS = 10000;

  // Tile selectors in priority order — first match wins.
  // The NYT class name has changed historically; try multiple patterns.
  const TILE_SELECTORS = [
    '[class^="Tile-module_tile"]',
    '[class*="Tile-module_tile"]',
    '[data-testid="tile"]',
  ];

  function showStatus(msg, isError = false) {
    statusMsg.textContent = msg;
    statusMsg.className = 'status-msg' + (isError ? ' status-error' : ' status-info');
  }

  function clearStatus() {
    statusMsg.textContent = '';
    statusMsg.className = 'status-msg';
  }

  function resetButton() {
    parseButton.disabled = false;
    parseButton.textContent = 'Get Hint';
  }

  function clearBoard() {
    Array.from(board.children).forEach(row => {
      Array.from(row.children).forEach(cell => {
        cell.textContent = '';
        cell.style.backgroundColor = '';
        cell.style.color = 'black';
        cell.onclick = null;
        cell.title = '';
        cell.style.cursor = 'default';
      });
    });
    currentRow = 0;
  }

  function renderWord(rowIndex, word, scoreStr, isHint) {
    const row = board.children[rowIndex];
    if (!row) return;
    for (let i = 0; i < 5; i++) {
      const cell = row.children[i];
      cell.textContent = word[i].toUpperCase();
      if (isHint) {
        cell.style.backgroundColor = '';
        cell.style.color = 'black';
        cell.style.cursor = 'pointer';
        cell.title = 'Click to copy word';
        cell.onclick = () => copyToClipboard(word, cell);
      } else {
        switch (scoreStr[i]) {
          case '2':
            cell.style.backgroundColor = '#6aaa64';
            cell.style.color = 'white';
            break;
          case '1':
            cell.style.backgroundColor = '#c9b458';
            cell.style.color = 'white';
            break;
          default:
            cell.style.backgroundColor = '#787c7e';
            cell.style.color = 'white';
        }
        cell.onclick = null;
        cell.style.cursor = 'default';
        cell.title = '';
      }
    }
  }

  function copyToClipboard(word, cell) {
    navigator.clipboard.writeText(word.toUpperCase()).then(() => {
      const original = cell.title;
      cell.title = 'Copied!';
      setTimeout(() => { cell.title = original; }, 1500);
    }).catch(() => {});
  }

  async function getHint(wordScores) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const rawQuery = wordScores.join('-');
      const response = await fetch(`${API_BASE}/${rawQuery}`, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      topHints = data.top_hints || [];

      if (data.possible_choices !== undefined) {
        possibleCount.innerHTML = `Possible Guesses<br>Left: ${data.possible_choices}`;
        if (topHints.length > 0) {
          possibleCount.style.cursor = 'pointer';
          possibleCount.title = 'Click to see top suggestions';
          possibleCount.onclick = showTopHints;
          hintsSection.textContent = '';
          hintsSection.classList.remove('show');
        } else {
          possibleCount.style.cursor = 'default';
          possibleCount.onclick = null;
          possibleCount.title = '';
        }
      }

      const hintWord = data.hint;
      if (!hintWord) {
        showStatus('No hint available from the solver.', true);
        resetButton();
        return;
      }

      if (currentRow >= 6) {
        showStatus('Board is full — refresh the Wordle page and try again.', true);
        resetButton();
        return;
      }

      renderWord(currentRow, hintWord, null, true);
      currentRow++;
      clearStatus();

    } catch (error) {
      clearTimeout(timeoutId);
      if (error.name === 'AbortError') {
        showStatus('Request timed out. Check your connection and try again.', true);
      } else {
        showStatus('Failed to get hint. Please try again.', true);
      }
      possibleCount.textContent = '';
      possibleCount.onclick = null;
      possibleCount.style.cursor = 'default';
      possibleCount.title = '';
      clearTopHints();
    } finally {
      resetButton();
    }
  }

  function showTopHints() {
    if (topHints.length === 0) {
      hintsSection.textContent = '';
      hintsSection.classList.remove('show');
      return;
    }

    if (hintsSection.classList.contains('show')) {
      hintsSection.textContent = '';
      hintsSection.classList.remove('show');
      return;
    }

    const topFiveHints = topHints.slice(0, 5);
    const hintsText = topFiveHints
      .map((hint, index) => `${index + 1}. ${hint.toUpperCase()}`)
      .join('<br>');

    hintsSection.innerHTML = `<strong>Top Suggestions (max 5):</strong><br>${hintsText}`;
    hintsSection.classList.add('show');
  }

  function clearTopHints() {
    hintsSection.textContent = '';
    hintsSection.classList.remove('show');
    topHints = [];
  }

  function parseWordle() {
    clearTopHints();
    clearStatus();
    possibleCount.textContent = '';
    possibleCount.onclick = null;
    possibleCount.style.cursor = 'default';
    possibleCount.title = '';
    clearBoard();

    parseButton.disabled = true;
    parseButton.textContent = 'Solving...';

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs.length || !tabs[0]) {
        showStatus('No active tab found.', true);
        resetButton();
        return;
      }

      const activeTab = tabs[0];
      if (!activeTab.url) {
        showStatus('Cannot access tab URL. Check extension permissions.', true);
        resetButton();
        return;
      }

      if (!activeTab.url.includes('nytimes.com/games/wordle')) {
        showStatus('Please open the Wordle game on the NYT website first.', true);
        resetButton();
        return;
      }

      chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        func: (selectors) => {
          let tiles = null;
          for (const sel of selectors) {
            const found = document.querySelectorAll(sel);
            if (found.length > 0) { tiles = found; break; }
          }
          if (!tiles || tiles.length === 0) return [];

          const formattedResults = [];
          let currentWord = '';
          let currentScore = '';
          let shouldContinue = true;

          tiles.forEach((tile, index) => {
            if (!shouldContinue || index >= 30) return;

            const letter = tile.textContent || '';
            const state = tile.getAttribute('data-state') || '';

            if (state === 'tbd' || state === 'empty') {
              shouldContinue = false;
              currentWord = '';
              currentScore = '';
              return;
            }

            currentWord += letter;

            let scoreDigit = '0';
            if (state === 'correct') scoreDigit = '2';
            else if (state === 'present') scoreDigit = '1';
            currentScore += scoreDigit;

            if ((index + 1) % 5 === 0) {
              if (currentWord) formattedResults.push(`${currentWord}${currentScore}`);
              currentWord = '';
              currentScore = '';
            }
          });
          return formattedResults;
        },
        args: [TILE_SELECTORS],
      }, async (results) => {
        if (chrome.runtime.lastError) {
          showStatus('Script error: ' + chrome.runtime.lastError.message, true);
          resetButton();
          return;
        }

        const wordData = results[0].result;

        if (!wordData || !wordData.length) {
          const starterWords = ['TARSE', 'RAISE', 'ARISE'];
          const randomWord = starterWords[Math.floor(Math.random() * starterWords.length)];
          renderWord(0, randomWord, null, true);
          currentRow = 1;
          possibleCount.innerHTML = 'Possible Guesses<br>Left: 2315';
          topHints = starterWords;
          possibleCount.style.cursor = 'pointer';
          possibleCount.title = 'Click to see recommended starter words';
          possibleCount.onclick = showTopHints;
          resetButton();
          return;
        }

        wordData.forEach((entry, rowIndex) => {
          renderWord(rowIndex, entry.slice(0, 5), entry.slice(5), false);
          currentRow = rowIndex + 1;
        });

        await getHint(wordData);
      });
    });
  }

  parseButton.addEventListener('click', parseWordle);
});
