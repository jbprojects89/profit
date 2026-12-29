export const KINDS = ['entrada', 'saida', 'a_receber', 'a_pagar'] as const;
export type Kind = (typeof KINDS)[number];

export const STATUS: Record<Kind, string> = {
  entrada: 'Recebido',
  saida: 'Pago',
  a_receber: 'A Receber',
  a_pagar: 'A Pagar',
};

export const METHODS = [
  'Pix',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Transferência Bancária',
  'Boleto',
] as const;

export const CATEGORIES = [
  'Alimentação', 'CEAGESP / CEASA', 'Moradia', 'Contas da casa', 'Transporte', 'Combustível', 'Saúde', 'Educação',
  'Lazer', 'Compras', 'Trabalho', 'Vendas', 'Impostos', 'Outros',
] as const;

export type Source = 'texto' | 'audio' | 'whatsapp';

/** Um movimento extraído da fala, possivelmente incompleto. */
export type Draft = {
  direction: 'in' | 'out' | null;
  settled: boolean | null;
  amountCents: number | null;
  counterparty: string | null;
  category: string | null;
  paymentMethod: string | null;
  factDate: string | null;
  dueDate: string | null;
  originalText?: string;
  attachmentId?: string | null;
  source?: Source;
  /** Pendência que talvez seja esta; aguardando "sim" ou "não". */
  candidateId?: string | null;
  candidateRejected?: boolean;
};

export type Intent =
  | 'registrar' | 'resumo' | 'listar_a_pagar' | 'listar_a_receber'
  | 'cancelar' | 'desfazer' | 'sim' | 'nao' | 'menu' | 'outro';

export type DocSpec = {
  kind: 'extrato' | 'resumo' | 'pagar' | 'receber' | 'lancamento' | 'relatorio';
  format: 'pdf' | 'png' | 'xlsx';
  /** Mês (AAAA-MM) no extrato, id no lançamento, período (AAAA-MM_AAAA-MM, vazio = tudo) no relatório. */
  ref: string;
};
export type Option = { id: string; title: string; hint?: string };
export type Reply = { text: string; options?: Option[]; doc?: DocSpec; fileId?: string;
  /** A IA conseguiu ouvir o áudio? O app usa para ligar ou desligar o ditado de reserva. */
  heardByAi?: boolean;
};

export type Interpretation = { intent: Intent; movements: Draft[] };

export type Transaction = {
  id: string;
  kind: Kind;
  status: string;
  amountCents: number;
  counterparty: string | null;
  category: string;
  paymentMethod: string | null;
  factDate: string;
  dueDate: string | null;
  attachmentId: string | null;
};

/** Comprovante guardado (foto ou PDF; áudios ficam de fora). */
export type FileItem = {
  id: string; name: string; mime: string; createdAt: string;
  transactionId: string | null;
  /** AAAA-MM em que ele aparece no Extrato. */
  month: string;
};

export type Signal = { tone: 'atencao' | 'positivo'; text: string };

export type Summary = {
  today: string;
  balance: number;
  receivable: number;
  payable: number;
  projected: number;
  monthIn: number;
  monthOut: number;
  undated: number;
  forecast: { date: string; balance: number }[];
  signals: Signal[];
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  source: Source;
  text: string;
  attachmentId: string | null;
  attachmentMime: string | null;
  attachmentName: string | null;
  options: Option[];
  doc: DocSpec | null;
  createdAt: string;
};

export type NoticePrefs = { due: boolean; week: boolean };

export type AppState = {
  user: { name: string; whatsapp: string | null; openingBalance: number };
  /** Endereço para convidar outras pessoas; os outros endereços da Vercel pedem login dela. */
  appUrl: string;
  whatsappReady: boolean;
  /** O número do Finn Pro é pessoal: só o dono dele conversa pelo WhatsApp. */
  whatsappPersonal: boolean;
  /** Áudio e imagem são lidos por IA neste servidor. */
  ai: boolean;
  /** Quem lê áudio e arquivo: o Gemini (Google) ou o AI Gateway da Vercel. */
  aiBy?: 'gemini' | 'vercel';
  /** Avisos automáticos; null quando este servidor não os envia. */
  notices: NoticePrefs | null;
  summary: Summary;
  transactions: Transaction[];
  files: FileItem[];
  messages: ChatMessage[];
};
