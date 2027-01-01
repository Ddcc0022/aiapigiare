// functions/v1/[[path]].js — Pages Function cho /v1/* (gateway)
import worker from "../../worker/src/index.js";

export const onRequest = async (context) => {
  return worker.fetch(context.request, context.env, context);
};
