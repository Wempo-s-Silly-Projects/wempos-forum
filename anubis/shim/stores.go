// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Stands in for upstream's lib/store/all/all.go, which only lists the store
// backends to compile in. Anubis's default store (memory) stays. bbolt (needs
// a real disk), Valkey and S3 are left out: they cannot work inside a Worker,
// and with them the program is too big for one (84 MiB against a 64 MiB cap).
package all

import (
	_ "github.com/TecharoHQ/anubis/lib/store/memory"
)
