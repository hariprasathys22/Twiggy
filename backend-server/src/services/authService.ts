import { randomUUID } from "node:crypto";
import { inrToPaise, type EvalTokenRequest } from "@twiggy/shared";
import { AuthError, NotFoundError } from "../lib/errors.js";
import {
  generateBearerToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../lib/crypto.js";
import type { ProfileRecord, TwiggyStore } from "../repositories/types.js";
import type { AuthContext } from "../types/express.js";

const DEFAULT_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  pune: { lat: 18.5204, lng: 73.8567 },
  chennai: { lat: 13.0827, lng: 80.2707 },
};

const DEFAULT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export class AuthService {
  constructor(
    private readonly store: TwiggyStore,
    private readonly tokenPepper: string,
    private readonly nowFn: () => Date = () => new Date()
  ) {}

  async register(input: {
    email: string;
    password: string;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ userId: string; token: string; expiresAt: Date }> {
    const passwordHash = await hashPassword(input.password);
    const { user } = await this.store.createUserWithProfile({
      email: input.email,
      passwordHash,
      profile: input.profile,
    });

    const { rawToken, expiresAt } = await this.issueToken(user.id, "register");
    return { userId: user.id, token: rawToken, expiresAt };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ userId: string; token: string; expiresAt: Date }> {
    const user = await this.store.findUserByEmail(input.email);
    if (!user) {
      throw new AuthError("Invalid email or password");
    }

    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      throw new AuthError("Invalid email or password");
    }

    const { rawToken, expiresAt } = await this.issueToken(user.id, "login");
    return { userId: user.id, token: rawToken, expiresAt };
  }

  async createEvalUserAndToken(
    input: EvalTokenRequest
  ): Promise<{ userId: string; token: string; expiresAt: Date }> {
    const cityKey = input.city.trim().toLowerCase();
    const location = input.location ?? DEFAULT_CITY_COORDS[cityKey] ?? { lat: 12.9716, lng: 77.5946 };
    const email = `eval-${randomUUID()}@twiggy.local`;
    const passwordHash = await hashPassword(randomUUID());

    const { user } = await this.store.createUserWithProfile({
      email,
      passwordHash,
      profile: {
        city: input.city,
        address: input.address ?? `Eval Address, ${input.city}`,
        location,
        diet: input.diet,
        allergens: input.allergens,
        budgetPaise:
          input.budget !== undefined ? inrToPaise(input.budget) : input.budgetPaise,
      },
    });

    const { rawToken, expiresAt } = await this.issueToken(user.id, "eval");
    return { userId: user.id, token: rawToken, expiresAt };
  }

  async verifyBearerToken(rawToken: string): Promise<AuthContext | null> {
    const tokenHash = hashToken(rawToken, this.tokenPepper);
    const record = await this.store.findActiveTokenByHash(tokenHash, this.nowFn());
    if (!record) return null;
    return { userId: record.userId, tokenId: record.id };
  }

  async getProfile(userId: string): Promise<ProfileRecord> {
    const profile = await this.store.getProfile(userId);
    if (!profile) {
      throw new NotFoundError("User profile not found");
    }
    return profile;
  }

  private async issueToken(
    userId: string,
    label: string
  ): Promise<{ rawToken: string; expiresAt: Date }> {
    const rawToken = generateBearerToken();
    const tokenHash = hashToken(rawToken, this.tokenPepper);
    const expiresAt = new Date(this.nowFn().getTime() + DEFAULT_TOKEN_TTL_MS);

    await this.store.createApiToken({
      userId,
      tokenHash,
      label,
      expiresAt,
    });

    return { rawToken, expiresAt };
  }
}
