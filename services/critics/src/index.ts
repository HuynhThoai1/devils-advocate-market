import { app, CRITIC_MODE, PORT } from "./app.js";

app.listen(PORT, () => {
  console.log(`[Critic ${CRITIC_MODE}] Running at http://localhost:${PORT}`);
});
