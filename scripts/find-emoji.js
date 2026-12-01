// Lista as linhas com emojis/símbolos nos arquivos indicados (ajuda de manutenção)
const fs = require('fs');
const re = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2190}-\u{21FF}\u{FF0B}]/u;
for (const f of process.argv.slice(2)) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) console.log(`${f}:${i + 1}: ${l.trim().slice(0, 230)}`); });
}
