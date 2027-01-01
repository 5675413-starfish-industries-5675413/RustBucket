import { build, command, suite } from "./sql.mjs";
command("apply");
try {
  build();
  for (const mode of ["lazy", "adaptive"]) suite(mode);
} catch (error) {
  command("rollback");
  throw error;
}
