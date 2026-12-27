import type { Channel } from '@gbemi/validation';

export interface CodeSender {
  send(channel: Channel, to: string, code: string): Promise<void>;
  /** A text message. Missing where no provider can send one. */
  text?(to: string, message: string): Promise<void>;
  /** True only when messages really reach phones. */
  live?: boolean;
}

/** Development only: prints the code instead of sending it. */
export const consoleSender: CodeSender = {
  async send(channel, to, code) {
    console.log(`[DEV] ${channel} OTP for ${to}: ${code}`);
  },
  async text(to, message) {
    console.log(`[DEV] text NOT sent to ${to}: ${message}`);
  },
};
