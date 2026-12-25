import type { Channel } from '@gbemi/validation';

export interface CodeSender {
  send(channel: Channel, to: string, code: string): Promise<void>;
}

/** Development only: prints the code instead of sending it. */
export const consoleSender: CodeSender = {
  async send(channel, to, code) {
    console.log(`[DEV] ${channel} OTP for ${to}: ${code}`);
  },
};
