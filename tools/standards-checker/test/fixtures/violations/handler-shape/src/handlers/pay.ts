// EXPECT handler-shape: 5
export async function postPayment(req: Request, res: Response, next: Next) {
  res.status(201).json({ ok: 1 });
  res.end();
  next(new InvalidRequest("x"));
  return respond(201, { ok: 1 });
}
export const list = async (res: Response) => res.sendStatus(204);
