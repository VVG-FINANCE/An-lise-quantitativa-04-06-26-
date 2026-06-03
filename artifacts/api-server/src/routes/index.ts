import { Router, type IRouter } from "express";
import healthRouter from "./health";
import forexRouter from "./forex";
import analysisRouter from "./analysis";
import signalsRouter from "./signals";
import systemRouter from "./system";
import adaptiveRouter from "./adaptive";

const router: IRouter = Router();

router.use(healthRouter);
router.use(forexRouter);
router.use(adaptiveRouter);
router.use(analysisRouter);
router.use(signalsRouter);
router.use(systemRouter);

export default router;
