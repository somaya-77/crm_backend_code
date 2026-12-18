import type { Request, Response } from "express";
import * as service from "../services/tasks.service";
import { taskCreate, taskPatch, taskQuery } from "../utility/schema";

// List of tasks
export async function list(req: Request, res: Response) {
  const q = taskQuery.parse(req.query);
  res.json(await service.listTasks(req.user!, q));
}

// Create task
export async function create(req: Request, res: Response) {
  const body = taskCreate.parse(req.body);
  res.status(201).json(await service.createTask(req.user!, body));
}

// Update task
export async function update(req: Request, res: Response) {
  const body = taskPatch.parse(req.body);
  res.json(await service.updateTask(req.user!, req.params.id, body));
}

// Remove task
export async function remove(req: Request, res: Response) {
  res.json(await service.deleteTask(req.user!, req.params.id));
}
