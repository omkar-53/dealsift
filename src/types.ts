export type Message = {
  id: string;
  sender: string;
  subject: string;
  body: string;
  received: Date;
  sourceUrl?: string;
};

export type Deal = {
  messageId: string;
  brand: string;
  subject: string;
  offer: string;
  percent: number | null;
  amount: number | null;
  code: string | null;
  minimum: number | null;
  expires: string | null;
  received: string;
  detail: string;
  sourceUrl: string;
  hidden: boolean;
};
