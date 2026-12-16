import { Router, type IRouter } from "express";
import healthRouter from "./health";
import mizanAssistantRouter from "./mizan-assistant";
import mizanRouter from "./mizan";
import mizanDataRouter from "./mizan-data";
import mizanJamiyyaRouter from "./mizan-jamiyya";

const router: IRouter = Router();

router.use(healthRouter);
router.use(mizanRouter);
router.use(mizanAssistantRouter);
router.use(mizanDataRouter);
router.use(mizanJamiyyaRouter);

export default router;
