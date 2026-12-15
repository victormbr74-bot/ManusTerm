# Portable-PTY 0.9.0

Source from crates.io at WezTerm commit `f8921727a11b9f8b073e8c24821d72fd41283500`. [Upstream package](https://crates.io/crates/portable-pty/0.9.0)

The Windows backend uses the `winapi` declarations for ConPTY. They preserve the Windows calling convention on x86. ManusTerm starts new terminals with a fresh viewport and the default ConPTY flags. [Microsoft CreatePseudoConsole documentation](https://learn.microsoft.com/windows/console/createpseudoconsole)
