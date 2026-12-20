declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth / optionalAuth middleware. */
      userId?: string;
    }
  }
}

export {};
