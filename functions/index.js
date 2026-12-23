import { onRequest } from "firebase-functions/v2/https";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

initializeApp();

export const makeReviewer = onRequest(async (req, res) => {
  // A simple, secure authorization check
  const authHeader = req.headers.authorization;
  if (!authHeader || authHeader !== "Bearer MY_ADMIN_SECRET") {
    res.status(403).send("Forbidden: Invalid Admin Secret");
    return;
  }

  const { email } = req.body;
  if (!email) {
    res.status(400).send("Missing email parameter");
    return;
  }

  try {
    const user = await getAuth().getUserByEmail(email);
    await getAuth().setCustomUserClaims(user.uid, { verificationReviewer: true });
    res.status(200).send({ message: `Successfully made ${email} a reviewer.` });
  } catch (error) {
    res.status(500).send({ error: error.message });
  }
});
