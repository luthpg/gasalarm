# Pitfalls: Environment & Shell

### Windows PowerShell 5.1 でのコマンド連結・POSIX 構文

- **NG**: Windows PowerShell 5.1 で `&&` / `||` や `rm -rf` / `grep` / `head -n` を使う。
- **OK**: セミコロン `;` と `$LASTEXITCODE` / `$?` 確認、および PowerShell コマンドレット（`Get-ChildItem`, `Select-String`, `Remove-Item` 等）を使う。
- **理由**: PowerShell 5.1 は `&&` 演算子や POSIX ツールを標準サポートしておらず構文エラーになるため。
- **参照**: `.agents/skills/pr-and-git-workflow/SKILL.md`

### 長文コミット・PR 本文のクォート崩れと UTF-8

- **NG**: 日本語やバッククォートを含む長文をシェル引数へ直接埋め込む。
- **OK**: 一時ファイルに UTF-8 で書き出し、`git commit -F <file>` や `gh pr create --body-file <file>` で渡してから削除する。
- **理由**: シェルエスケープ崩れや文字化けを防ぐため。
- **参照**: `.agents/skills/pr-and-git-workflow/SKILL.md`

### リモート状態変更コマンドの単独実行

- **NG**: `gh pr merge` や `gh release create` を閲覧系コマンド（`gh pr view` 等）と連結して実行する。
- **OK**: 状態変更コマンドは承認を得たうえで単独実行する。
- **理由**: 意図しないリモート変更や確認漏れを防ぐため。
- **参照**: `.agents/skills/pr-and-git-workflow/SKILL.md`
