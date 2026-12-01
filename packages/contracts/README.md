# DollarinoCopyVault (Non-Custodial Smart Vault)

قرارداد هوشمند غیرمتمرکز **DollarinoCopyVault** برای اجرای کپی‌ترید ۲۴/۷ روی شبکه‌های EVM (BSC, Base, Arbitrum, Ethereum) بدون نیاز به ۱۲ کلمه امنیتی.

## قفل‌های امنیتی قرارداد (On-Chain)
1. **برداشت فقط به کیف‌پول خود مالک (`withdrawTokenToOwner` / `withdrawNativeToOwner`):** کلید ربات (`sessionExecutor`) هیچ تابعی برای برداشت دارایی ندارد.
2. **سقف بودجه جداگانه برای هر تریدر (`traderAllowances[traderId]`):** حتی اگر در کیف‌پول اصلی ۱۰۰۰ دلار و در خزانه ۱۰۰ دلار باشد، ربات برای تریدر A دقیقاً تا سقف ۱۰ دلار اجازه خرید دارد.
3. **فقط دکس‌های مجاز (`allowedRouters`):** فقط روترهای معتبر (PancakeSwap, Uniswap, Odos) قابل فراخوانی هستند و Approval دقیقاً به اندازه همان تراکنش صادر و بلافاصله صفر می‌شود.
4. **توقف اضطراری تک‌کلیکی (`emergencyKillSwitch`):** در یک تراکنش هم ربات متوقف و هم کلید نشست باطل می‌شود.

> قبل از استقرار روی Mainnet با مبالغ بالا، حتماً روی Testnet (BSC Testnet / Base Sepolia) تست و Audit کامل انجام دهید.
