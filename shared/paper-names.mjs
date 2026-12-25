// Community names need not occur in the original PDF (e.g. AlexNet).
// An entry identifies a particular work, never a keyword in a reading note.
// The first author's name also allows a high-confidence match before a
// model request, even for a PDF with no line breaks between title and author.
const papers = [
  ['Transformer', 'Attention Is All You Need', 'Ashish Vaswani'],
  ['ResNet', 'Deep Residual Learning for Image Recognition', 'Kaiming He'],
  ['Adam', 'Adam: A Method for Stochastic Optimization', 'Diederik P. Kingma'],
  ['AdamW', 'Decoupled Weight Decay Regularization', 'Ilya Loshchilov'],
  ['AlexNet', 'ImageNet Classification with Deep Convolutional Neural Networks', 'Alex Krizhevsky'],
  ['Dropout', 'Dropout: A Simple Way to Prevent Neural Networks from Overfitting', 'Nitish Srivastava'],
  ['word2vec', 'Efficient Estimation of Word Representations in Vector Space', 'Tomas Mikolov'],
  ['Seq2Seq', 'Sequence to Sequence Learning with Neural Networks', 'Ilya Sutskever'],
  ['Bahdanau Attention', 'Neural Machine Translation by Jointly Learning to Align and Translate', 'Dzmitry Bahdanau'],
  ['LayerNorm', 'Layer Normalization', 'Jimmy Lei Ba'],
  // Proceedings and byline verified at https://proceedings.mlr.press/v37/ioffe15.html
  ['BatchNorm', 'Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift',
    'Sergey Ioffe', { provider: 'PMLR', venue: 'ICML 2015', coauthor: 'Christian Szegedy' }],
];

const fold = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const entries = papers.map(([name, title, first, publication]) =>
  ({ name, title, first: fold(first), identity: fold(title), publication }));
const arxivLine = /^arxiv:\s*\d{4}\.\d{4,5}(?:v\d+)?(?:\s+\[[^\]]+\]\s+\d+ \w+ \d{4})?$/i;
const conferenceLine = /^(?:published (?:as a (?:conference )?paper )?(?:in|at)|accepted (?:at|by))\s+[\w.-]+[ ,]+\d{4}(?:\s+\(?(?:poster|oral|spotlight)\)?)?[. ]*$/i;
const journalLine = /^Journal of Machine Learning Research\s+\d+\s+\(\d{4}\)\s+\d+[-–]\d+(?:\s+Submitted\s+[\d/]+[;,]\s+Published\s+[\d/]+)?$/i;

export function landmarkHeading(header) {
  // Only strip recognizable publisher or arXiv banners. Never search through
  // an abstract, lecture heading, comparison or bibliography to find a match.
  const lines = header.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 12);
  while (lines.length && [arxivLine, conferenceLine, journalLine].some(pattern => pattern.test(lines[0]))) lines.shift();
  const start = lines.join('\n').split(/\babstract\b|摘要/iu, 1)[0];
  const heading = fold(start);
  for (const { name, title, first, identity, publication } of entries) {
    if (!heading.startsWith(identity)) continue;
    const byline = heading.slice(identity.length);
    const confirmed = byline.startsWith(first);
    // With no matching byline, require the full title on complete lines
    // and corroboration by the usual title extraction step.
    if (!confirmed && !lines.slice(0, 5).some((_, i) => fold(lines.slice(0, i + 1).join('')) === identity)) continue;
    const record = publication && confirmed && byline.includes(fold(publication.coauthor)) ? publication : undefined;
    return { name, title, confirmed, record };
  }
}

export function matchesLandmark(heading, title) {
  return !!heading && fold(heading.title) === fold(title);
}
