// The unsigned entry point runs only the two loopback proposal tests.
import { checkUnsigned } from "./sign.mjs";

try {
  const { report } = await checkUnsigned(process.argv.slice(2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid fixture response" : error.message);
  process.exitCode = 1;
}
