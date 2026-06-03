import { Router, type IRouter } from "express";
import {
  generateSignal,
  getSignalHistory,
  getSignalSummary,
} from "../lib/signalGenerator";
import { generateMultiSignal } from "../lib/multiSignalGenerator";
import {
  GenerateSignalResponse,
  GetSignalHistoryResponse,
  GetSignalSummaryResponse,
  GetMultiSignalResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/signals/generate", (_req, res): void => {
  const signal = generateSignal();
  const response = GenerateSignalResponse.parse(signal);
  res.json(response);
});

router.get("/signals/multi", (_req, res): void => {
  const multi = generateMultiSignal();
  const response = GetMultiSignalResponse.parse(multi);
  res.json(response);
});

router.get("/signals/history", (_req, res): void => {
  const history = getSignalHistory();
  const response = GetSignalHistoryResponse.parse(history);
  res.json(response);
});

router.get("/signals/summary", (_req, res): void => {
  const summary = getSignalSummary();
  const response = GetSignalSummaryResponse.parse(summary);
  res.json(response);
});

export default router;
