import { build, command, suite } from "./sql.mjs";
command("rollback");
build();
suite("restored");
