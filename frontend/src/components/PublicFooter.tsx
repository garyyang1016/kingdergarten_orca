import { Link } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';
import { useI18n } from '../i18n';

export function PublicFooter() {
  const { t } = useI18n();
  return (
    <footer className="site-footer site-footer--with-bottom-nav">
      <div className="container">
        <div className="site-footer__grid">
          <div className="stack-3">
            <BrandLogo />
            <p className="text-muted" style={{ fontSize: 13.5, maxWidth: 340 }}>
              {t.brand.tagline}
            </p>
            <div className="stack-2 text-muted" style={{ fontSize: 12.5 }}>
              <div>地址：{t.brand.address}</div>
              <div>電話：{t.brand.phone} ｜ 信箱：{t.brand.email}</div>
              <div>服務時間：{t.brand.hours}</div>
            </div>
          </div>

          <div>
            <h3 className="site-footer__heading">快速導覽</h3>
            <ul className="site-footer__links">
              <li><Link to="/philosophy">教學方針與課程</Link></li>
              <li><Link to="/teachers">師資團隊介紹</Link></li>
              <li><Link to="/facilities">環境與教具資源</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="site-footer__heading">家長服務</h3>
            <ul className="site-footer__links">
              <li><Link to="/announcements">園務公告查詢</Link></li>
              <li><Link to="/calendar">學期行事曆</Link></li>
              <li><Link to="/tour-booking">預約入園參觀</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="site-footer__heading">系統入口</h3>
            <ul className="site-footer__links">
              <li><Link to="/contact-book/parent">家長聯絡簿登入</Link></li>
              <li><Link to="/contact-book/teacher">老師工作台</Link></li>
              <li><Link to="/admin">園長後台管理</Link></li>
              <li><Link to="/activate">邀請碼啟用帳號</Link></li>
            </ul>
          </div>
        </div>

        <div className="site-footer__bottom">
          <span>{t.brand.copyright}</span>
          <span>隱私權保護 ｜ 幼生個資管理說明 ｜ 餐點與安全公告</span>
        </div>
      </div>
    </footer>
  );
}
