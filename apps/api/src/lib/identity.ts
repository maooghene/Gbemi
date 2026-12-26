export interface IdentityCheck {
  provider: string;
  check(nin: string, fullName: string): Promise<boolean>;
}

/** Stand-in until a verification provider is chosen. It accepts any NIN, so do not use real ones. */
export const simulatedIdentityCheck: IdentityCheck = {
  provider: 'simulated',
  async check() {
    return true;
  },
};
