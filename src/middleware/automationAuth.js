import { timingSafeEqual } from "node:crypto";

export const automationAuth = (req, res, next) => {
  const expected = process.env.AUTOMATION_API_KEY;

  const provided = req.get("x-api-key");

  if (
    !expected ||
    expected.length < 32 ||
    !provided
  ) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (
    a.length !== b.length ||
    !timingSafeEqual(a, b)
  ) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  next();
};