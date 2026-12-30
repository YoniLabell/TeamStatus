import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { request } from "../db/schema";
import type { AppEnv } from "../env";
import { toRole } from "../lib/access";
import { AppError, forbidden, parse } from "../lib/errors";
import { notifyAdminsOfRequest, notifyRequesterOfDecision } from "../lib/push";
import {
  cancelBody,
  cancelRequest,
  createBody,
  createRequest,
  decideRequest,
  decisionBody,
  editBody,
  editRequest,
  getRequestDetail,
  listQuery,
  listRequests,
  summarizeYear,
  summaryQuery,
} from "../lib/requests";

export const requestRoutes = new Hono<AppEnv>()
  // תמיד רק הבקשות של המשתמש המחובר
  .get("/", async (c) => {
    const query = parse(listQuery, c.req.query());
    return c.json(await listRequests(c.var.db, eq(request.userId, c.var.user.id), query));
  })
  /** מנהל מערכת מאשר בקשות ואינו מגיש. בקשות שהגיש לפני שמונה נשארות, ואפשר לבטל אותן. */
  .post("/", async (c) => {
    if (toRole(c.var.user) === "admin") {
      throw new AppError(403, "ADMIN_CANNOT_REQUEST", "מנהל מערכת לא מגיש בקשות");
    }
    const body = parse(createBody, await c.req.json());
    const { id, created } = await createRequest(c.var.db, c.var.user.id, body);
    if (created) notifyAdminsOfRequest(c, id);
    return c.json(await getRequestDetail(c.var.db, id, c.var.user.id), created ? 201 : 200);
  })
  .get("/summary", async (c) => {
    const { year } = parse(summaryQuery, c.req.query());
    return c.json(await summarizeYear(c.var.db, eq(request.userId, c.var.user.id), year));
  })
  .get("/:id", async (c) =>
    c.json(await getRequestDetail(c.var.db, c.req.param("id"), c.var.user.id)),
  )
  .put("/:id", async (c) => {
    const id = c.req.param("id");
    await editRequest(c.var.db, id, c.var.user.id, parse(editBody, await c.req.json()));
    return c.json(await getRequestDetail(c.var.db, id, c.var.user.id));
  })
  .post("/:id/cancel", async (c) => {
    const id = c.req.param("id");
    const { version } = parse(cancelBody, await c.req.json());
    await cancelRequest(c.var.db, id, c.var.user.id, version);
    return c.json(await getRequestDetail(c.var.db, id, c.var.user.id));
  })
  .post("/:id/decision", async (c) => {
    // ההרשאה עצמה נבדקת שוב בתוך השאילתה. כאן רק תשובה ברורה למפקח, שרואה את הבקשה.
    if (toRole(c.var.user) === "supervisor") throw forbidden();
    const id = c.req.param("id");
    await decideRequest(c.var.db, id, c.var.user.id, parse(decisionBody, await c.req.json()));
    const detail = await getRequestDetail(c.var.db, id, c.var.user.id);
    notifyRequesterOfDecision(c, id, detail.requester.id);
    return c.json(detail);
  });
