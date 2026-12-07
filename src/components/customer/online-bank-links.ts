type OnlineBankLink = { name: string; url: string };

// Retail banking portals linked by the banks. App-only banks link to their
// official sign-in instructions.
export const onlineBankLinks: readonly OnlineBankLink[] = [
  { name: "Affin Bank", url: "https://ibanking.affinalways.com/" },
  { name: "Agrobank", url: "https://www.agronet.com.my/rib/common/Login.do" },
  {
    name: "Alliance Bank",
    url: "https://www.allianceonline.com.my/personal/login/login.do",
  },
  { name: "AmBank", url: "https://ambank.amonline.com.my/" },
  { name: "Bank Islam", url: "https://web.bimb.com/" },
  { name: "Bank Muamalat", url: "https://www.i-muamalat.com.my/" },
  {
    name: "Bank of China Malaysia",
    url: "https://ap.ebs.bankofchina.com/login.html",
  },
  { name: "Bank Rakyat", url: "https://www.irakyat.com.my/" },
  { name: "BSN", url: "https://www.mybsn.com.my/mybsn/login/login.do" },
  { name: "CIMB", url: "https://www.cimbclicks.com.my/clicks/#/" },
  {
    name: "Hong Leong Bank",
    url: "https://s.hongleongconnect.my/rib/app/fo/login",
  },
  { name: "HSBC Malaysia", url: "https://www.hsbc.com.my/online/dashboard/" },
  {
    name: "KAF Digital Bank (app sign-in guide)",
    url: "https://hello.kaf.com.my/en_US/login-the-mobile-application",
  },
  { name: "Kuwait Finance House", url: "https://www.kfhonline.com.my/" },
  {
    name: "Maybank",
    url: "https://www.maybank2u.com.my/home/m2u/common/login.do",
  },
  {
    name: "MBSB Bank",
    url: "https://www.mbsbjourney.com/rib/",
  },
  { name: "OCBC Malaysia", url: "https://www.ocbc.com.my/internet-banking" },
  {
    name: "Public Bank",
    url: "https://www2.pbebank.com/myIBK/apppbb/servlet/BxxxServlet?RDOName=BxxxAuth&MethodName=login",
  },
  { name: "RHB Bank", url: "https://onlinebanking.rhbgroup.com/my/login" },
  {
    name: "Standard Chartered Malaysia",
    url: "https://retail.sc.com/my/nfs/login.htm",
  },
  { name: "UOB Malaysia", url: "https://pib.uob.com.my/" },
];
