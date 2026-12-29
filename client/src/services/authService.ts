const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

export interface AuthUser {
  id: string;
  name: string;
  mobile_number: string;
  email: string | null;
  preferred_language: string;
  created_at: string;
}

export interface SignupPayload {
  name: string;
  mobile_number: string;
  email?: string | null;
  password: string;
  preferred_language: string;
}

export interface LoginPayload {
  mobile_number: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export class AuthApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthApiError";
    this.status = status;
  }
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body?.detail) && body.detail.length > 0) {
      const first = body.detail[0];
      if (typeof first?.msg === "string") {
        return first.msg.replace(/^Value error,\s*/i, "");
      }
    }
  } catch {
    // Fall back to generic message when response body is not JSON.
  }
  return "Request failed. Please try again.";
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new AuthApiError(message, response.status);
  }

  return (await response.json()) as T;
}

export function signupUser(payload: SignupPayload): Promise<AuthUser> {
  return authFetch<AuthUser>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginUser(payload: LoginPayload): Promise<LoginResponse> {
  return authFetch<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function logoutUser(): Promise<{ message: string }> {
  return authFetch<{ message: string }>("/api/auth/logout", {
    method: "POST",
  });
}

export function fetchCurrentUser(): Promise<AuthUser> {
  return authFetch<AuthUser>("/api/auth/me", {
    method: "GET",
  });
}

export interface ProfileUpdatePayload {
  name?: string;
  preferred_language?: string;
}

export function updateUserProfile(
  payload: ProfileUpdatePayload
): Promise<AuthUser> {
  return authFetch<AuthUser>("/api/users/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
