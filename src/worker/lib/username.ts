import { z } from "zod";
import { isValidUsername, normalizeUsername } from "../../shared/username";
import { invalid } from "./errors";

export const usernameField = z.string().max(254).transform(normalizeUsername).refine(isValidUsername);
export const usernameTaken = () => invalid({ username: "שם המשתמש תפוס. יש לבחור שם אחר." });
