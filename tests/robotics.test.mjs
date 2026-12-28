import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { extractWithAdapter, getAdapterForFile } from "../scripts/intel/adapters/index.mjs";
import { adoptProject, formatAdoptReport } from "../scripts/intel/adopt.mjs";
import { auditProject } from "../scripts/intel/audit.mjs";
import { evaluateGuard } from "../scripts/governance.mjs";
import { TOOL_DEFINITIONS } from "../scripts/mcp-server.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempGitRepo(prefix = "ske-robotics-") {
  const root = mkdtempSync(join(tmpdir(), prefix));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Robotics Test"]);
  git(root, ["config", "user.email", "ske-robotics@example.com"]);
  writeRel(root, ".gitignore", ".ske/\n");
  return root;
}

function commitAndBranch(root, branch = "feat/robotics-change") {
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "-b", branch]);
  return baseCommit;
}

function writePacket(packetDir, baseCommit, allowedPaths = ["**/*"], riskTier = "B") {
  const fullPath = join(packetDir, "packet.json");
  writeRel(
    packetDir,
    "packet.json",
    JSON.stringify({
      id: "TASK-ROB-001",
      objective: "Test robotics guard rules",
      baseCommit,
      status: "in_progress",
      dependencies: [],
      allowedPaths,
      forbiddenPaths: [],
      riskTier,
      acceptanceCriteria: ["Guard classifies robotics tiers accurately"],
      verificationCommands: ["node --test tests/robotics.test.mjs"],
    }, null, 2),
  );
  return fullPath;
}

test("cpp adapter routes all C/C++ extensions and separates local vs system includes", () => {
  for (const ext of [".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx"]) {
    const adapter = getAdapterForFile(`src/module${ext}`);
    assert.equal(adapter.name, "cpp", `expected cpp adapter for ${ext}`);
    assert.equal(typeof adapter.extract, "function");
  }

  const sample = `
// #include "ignored_comment.hpp"
#include <rclcpp/rclcpp.hpp>
#include <memory>
#include "arm_controller.hpp"
#include "kinematics/ik_solver.h"

/* class CommentedOut {}; */
struct JointState {
  double position;
};

class ArmController : public rclcpp::Node {
public:
  void update(double dt) {
    if (dt <= 0.0) {
      return;
    }
  }
};

static double clampTorque(double val) {
  return val;
}

int computeTrajectory(int steps);
`;

  const extracted = extractWithAdapter(sample, "src/arm_controller.cpp");
  assert.equal(extracted.adapter, "cpp");
  assert.deepEqual(extracted.imports, ["arm_controller.hpp", "kinematics/ik_solver.h"]);
  assert.deepEqual(extracted.systemImports, ["memory", "rclcpp/rclcpp.hpp"]);
  assert.ok(extracted.exports.includes("ArmController"));
  assert.ok(extracted.exports.includes("JointState"));
  assert.ok(extracted.exports.includes("computeTrajectory"));
  assert.ok(!extracted.exports.includes("CommentedOut"));
  assert.ok(!extracted.exports.includes("if"));
  assert.ok(extracted.internalFunctions.includes("clampTorque"));
});

test("adopt and audit detect ROS 2 repo and recommend native verification tools", () => {
  const root = makeTempGitRepo("ske-ros2-");
  try {
    writeRel(root, "package.xml", "<package format=\"3\"><name>arm_pkg</name></package>\n");
    writeRel(root, "CMakeLists.txt", "cmake_minimum_required(VERSION 3.8)\nproject(arm_pkg)\n");
    writeRel(root, "src/arm_controller.cpp", '#include "arm_controller.hpp"\nclass ArmController {};\n');
    writeRel(root, "scripts/telemetry_node.py", "def publish_state():\n    return True\n");

    const adopt = adoptProject(root);
    assert.equal(adopt.domainProfile, "robotics");
    assert.equal(adopt.robotics.active, true);
    const adoptTools = adopt.robotics.recommendedTools.map((t) => t.tool);
    for (const expected of ["colcon test", "ament_lint", "clang-format", "cppcheck", "pytest"]) {
      assert.ok(adoptTools.includes(expected), `adopt missing tool: ${expected}`);
    }
    const adoptText = formatAdoptReport(adopt);
    assert.match(adoptText, /robotics/i);
    assert.match(adoptText, /colcon test/);

    const audit = auditProject(root);
    assert.equal(audit.domainProfile, "robotics");
    assert.equal(audit.robotics.active, true);
    const auditTools = audit.recommendedTools.map((t) => t.tool);
    for (const expected of ["colcon test", "ament_lint", "clang-format", "cppcheck", "pytest"]) {
      assert.ok(auditTools.includes(expected), `audit missing tool: ${expected}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("non-robotics repo emits no ROS 2 noise in adopt or audit", () => {
  const root = makeTempGitRepo("ske-web-");
  try {
    writeRel(root, "package.json", JSON.stringify({ name: "web-app", version: "1.0.0", type: "module" }, null, 2));
    writeRel(root, "src/index.mjs", "export function hello() { return 'hi'; }\n");

    const adopt = adoptProject(root);
    assert.equal(adopt.domainProfile, undefined);
    assert.equal(adopt.robotics, undefined);
    assert.ok(!formatAdoptReport(adopt).includes("colcon test"));

    const audit = auditProject(root);
    assert.equal(audit.domainProfile, undefined);
    assert.equal(audit.robotics, undefined);
    assert.ok(!audit.recommendedTools.some((t) => t.source === "robotics-pack"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("robotics domain escalates pid_gains.yaml and robot.urdf to Tier C (needs --approve-tier-c)", () => {
  for (const relFile of ["config/pid_gains.yaml", "urdf/robot.urdf"]) {
    const root = makeTempGitRepo("ske-rob-tierc-");
    const packetDir = mkdtempSync(join(tmpdir(), "ske-rob-pkt-"));
    try {
      writeRel(root, "ske.config.json", JSON.stringify({ domainProfile: "robotics" }, null, 2));
      writeRel(root, relFile, "initial: true\n");
      const baseCommit = commitAndBranch(root);
      const packetPath = writePacket(packetDir, baseCommit, ["config/**", "urdf/**"]);

      writeRel(root, relFile, "updated: true\n");

      const blocked = evaluateGuard(root, { packetPath, baseCommit });
      assert.equal(blocked.status, "BLOCKED", `expected BLOCKED for ${relFile}`);
      assert.equal(blocked.effectiveRiskTier, "C");
      assert.equal(blocked.domainProfile, "robotics");
      assert.equal(blocked.approvalRequired, true);

      const approved = evaluateGuard(root, { packetPath, baseCommit, approveTierC: true });
      assert.equal(approved.status, "PASS", `expected PASS with approveTierC for ${relFile}`);
      assert.equal(approved.effectiveRiskTier, "C");
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(packetDir, { recursive: true, force: true });
    }
  }
});

test("robotics domain unconditionally blocks safety_limits.yaml and estop.yaml as Tier D", () => {
  for (const relFile of ["config/safety_limits.yaml", "config/estop.yaml"]) {
    const root = makeTempGitRepo("ske-rob-tierd-");
    const packetDir = mkdtempSync(join(tmpdir(), "ske-rob-pkt-"));
    try {
      writeRel(root, "package.xml", "<package format=\"3\"><name>arm_pkg</name></package>\n");
      writeRel(root, relFile, "max_torque: 10\n");
      const baseCommit = commitAndBranch(root);
      const packetPath = writePacket(packetDir, baseCommit, ["config/**"]);

      writeRel(root, relFile, "max_torque: 999\n");

      const withoutApproval = evaluateGuard(root, { packetPath, baseCommit });
      assert.equal(withoutApproval.status, "BLOCKED", `expected BLOCKED for ${relFile}`);
      assert.equal(withoutApproval.effectiveRiskTier, "D");
      assert.ok(withoutApproval.violations.some((v) => v.reason === "robotics_safety_tier_d"));

      const withApproval = evaluateGuard(root, { packetPath, baseCommit, approveTierC: true });
      assert.equal(withApproval.status, "BLOCKED", `Tier D must remain BLOCKED even with approveTierC for ${relFile}`);
      assert.equal(withApproval.effectiveRiskTier, "D");
      assert.ok(withApproval.errors.some((e) => e.includes("robotics safety-critical path")));
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(packetDir, { recursive: true, force: true });
    }
  }
});

test("non-robotics repo has no Tier C/D escalation for pid_gains.yaml or safety_limits.yaml", () => {
  const root = makeTempGitRepo("ske-nonrob-");
  const packetDir = mkdtempSync(join(tmpdir(), "ske-nonrob-pkt-"));
  try {
    writeRel(root, "package.json", JSON.stringify({ name: "plain-app", version: "1.0.0" }, null, 2));
    writeRel(root, "config/pid_gains.yaml", "kp: 1\n");
    writeRel(root, "config/safety_limits.yaml", "note: generic\n");
    const baseCommit = commitAndBranch(root);
    const packetPath = writePacket(packetDir, baseCommit, ["config/**"]);

    writeRel(root, "config/pid_gains.yaml", "kp: 2\n");
    writeRel(root, "config/safety_limits.yaml", "note: updated\n");

    const res = evaluateGuard(root, { packetPath, baseCommit });
    assert.equal(res.status, "PASS");
    assert.equal(res.effectiveRiskTier, "B");
    assert.equal(res.domainProfile, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(packetDir, { recursive: true, force: true });
  }
});

test("CLI guard supports --domain robotics and MCP server keeps exactly 6 tools", () => {
  assert.equal(TOOL_DEFINITIONS.length, 6);

  const root = makeTempGitRepo("ske-rob-cli-");
  const packetDir = mkdtempSync(join(tmpdir(), "ske-rob-cli-pkt-"));
  try {
    writeRel(root, "config/estop.yaml", "enabled: true\n");
    const baseCommit = commitAndBranch(root);
    const packetPath = writePacket(packetDir, baseCommit, ["config/**"]);
    writeRel(root, "config/estop.yaml", "enabled: false\n");

    const run = spawnSync(
      process.execPath,
      [SKE_CLI, "guard", "--packet", packetPath, "--base", baseCommit, "--domain", "robotics", "--json"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(run.status, 1);
    const payload = JSON.parse(run.stdout);
    assert.equal(payload.effectiveRiskTier, "D");
    assert.equal(payload.domainProfile, "robotics");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(packetDir, { recursive: true, force: true });
  }
});
