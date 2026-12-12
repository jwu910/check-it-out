import chalk from "chalk";
import { ChildProcess, spawn } from "node:child_process";

import { Ref, Remote } from "../types.js";

import * as config from "./config.js";

let gitResponse: ChildProcess;

/**
 * Run a git command with the terminal attached to its stdin, stdout and
 * stderr. Used for git commands that may prompt for credentials (for
 * example an SSH key passphrase or HTTPS username/password during a
 * fetch): the caller suspends the UI and hands the terminal over to git,
 * so the user can answer those prompts. Commands run this way write
 * directly to the terminal instead of being captured, so execGit()
 * resolves with an empty string for them.
 */
export type GitCommandRunner = (args: string[]) => ChildProcess;

/**
 * Kill the most recently created child process
 * Used to force exit from loading box
 *
 * @returns {void}
 */
export const closeGitResponse = () => {
  gitResponse?.kill();
};

/**
 * Get references and parse through data to build branch array and remote list.
 *
 * @returns {Promise<Remote[]>} payload and uniqueRemotes
 */
export const getRefData = async (): Promise<Remote[]> => {
  const refs = await getRefs();

  const remotes: Remote[] = [];

  for (const ref of refs) {
    let remote = remotes.find((remote) => remote.name === ref.remoteName);

    if (remote === undefined) {
      remote = { name: ref.remoteName, refs: [] };

      remotes.push(remote);
    }

    remote.refs.push(ref);
  }

  return remotes;
};

/**
 * Pull branch information from selection and pass as args to execGit().
 *
 * Returns a promise that resolves when the user has successfully checked out
 * target branch
 *
 * @param {string} branch
 * @param {string} remote
 * @param {GitCommandRunner} [runInTerminal] Runner that gives git the
 * terminal, so checkout hooks or filters (for example Git LFS) can
 * prompt for credentials if they need to.
 * @returns {Promise<string>}
 */
export const doCheckoutBranch = (
  branch: string,
  remote: string,
  runInTerminal?: GitCommandRunner,
) => {
  let branchPath = "";

  if (remote && remote !== "local" && remote !== "origin") {
    branchPath = [remote, branch].join("/");
  } else {
    branchPath = branch;
  }

  const args = ["checkout", branchPath];

  return execGit(args, runInTerminal);
};

/**
 * Return name of current branch.
 *
 * @returns {Promise<string>} Name of current branch
 */
export const getCurrentBranch = (): Promise<string> => {
  const args = ["rev-parse", "--abbrev-ref", "HEAD"];

  return execGit(args);
};

/**
 * Execute git command with passed arguments.
 * Example: ['fetch', '-pv']
 *
 * Without a runner, stdout and stderr are captured and the captured
 * stdout is returned. With a runner (see GitCommandRunner), git owns
 * the terminal so it can prompt for credentials; its output goes
 * straight to the terminal and an empty string is returned instead.
 *
 * @param {string[]} args
 * @param {GitCommandRunner} [runInTerminal]
 * @returns {Promise<string>}
 */
const execGit = (
  args: string[],
  runInTerminal?: GitCommandRunner,
): Promise<string> => {
  return new Promise((resolve, reject) => {
    let dataString = "";
    let errorString = "";

    gitResponse = runInTerminal ? runInTerminal(args) : spawn("git", args);

    gitResponse.stdout?.setEncoding("utf8");
    gitResponse.stderr?.setEncoding("utf8");

    gitResponse.stdout?.on("data", (data) => (dataString += data));
    gitResponse.stderr?.on("data", (data) => (errorString += data));

    gitResponse.on("error", (error) => {
      reject(error.message);
    });

    gitResponse.on("exit", (code, signal) => {
      if (code === 0) {
        resolve(dataString.toString());
      } else if (signal === "SIGTERM") {
        reject(signal);
      } else if (runInTerminal) {
        // git already reported the failure on the terminal it owned.
        reject(
          `git ${args.join(" ")} failed with exit code ${code}. ` +
            "See the git output above for details.",
        );
      } else if (errorString.toString().includes("unknown field name")) {
        reject(
          errorString.toString() +
            "Unable to resolve git call. \n" +
            "Check custom configs at your Check It Out configuration path, or call Check It Out with the following flag to reset to default configs: " +
            chalk.bold("--reset-config"),
        );
      } else {
        reject(errorString.toString());
      }
    });
  });
};

/**
 * Call git fetch with a prune and quiet flag.
 *
 * Fetching talks to the remote, so it may need credentials. Pass a
 * runner to give git the terminal for those prompts.
 *
 * @param {GitCommandRunner} [runInTerminal]
 * @returns {Promise<string>}
 */
export const doFetchBranches = (runInTerminal?: GitCommandRunner) => {
  const args = ["fetch", "-pq"];

  return execGit(args, runInTerminal);
};

/**
 * Format output from getBranchesFrom() and return an array of arrays containing
 * formatted lines for the data table.
 *
 * @param {String} output String list of each ref associated with repository
 * @returns {Promise<Ref[]>} Array containing an array of line items representing branch information
 */
export const formatRemoteBranches = async (output: string): Promise<Ref[]> => {
  let remoteBranchArray: Ref[] = [];

  const selectedBranch = await getCurrentBranch();

  const outputArray = output.trim().split("\n");

  outputArray.map((line, index) => {
    const currLine = line.split("/");

    const currBranch =
      currLine[1] === "remotes"
        ? currLine.slice(3).join("/")
        : currLine.slice(2).join("/");

    const currRemote = currLine[1] === "remotes" ? currLine[2] : currLine[1];

    const active =
      currLine[1] === "heads" && currBranch === selectedBranch.trim();

    const selected = active ? "*" : " ";

    if (currLine[currLine.length - 1] === "HEAD") {
      return;
    } else if (currLine[1] === "stash") {
      return;
    }

    remoteBranchArray.push({
      active,
      id: index,
      name: currBranch,
      remoteName: currRemote,
    });
  });

  return remoteBranchArray;
};

/**
 * Print all refs associated with git repository.
 *
 * @returns {Promise<Ref[]>} String list of each ref associated with repository.
 */
const getRefs = async () => {
  const args = [
    "for-each-ref",
    `--sort=${config.getSort()}`,
    "--format=%(refname)",
    "--count=500",
  ];

  return formatRemoteBranches(await execGit(args));
};
