import { Router, type IRouter } from "express";
import healthRouter from "./health";
import mizanAssistantRouter from "./mizan-assistant";
import mizanRouter from "./mizan";

const router: IRouter = Router();

router.use(healthRouter);
router.use(mizanRouter);
router.use(mizanAssistantRouter);

export default router;
